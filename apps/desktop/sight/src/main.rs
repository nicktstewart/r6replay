//! r6-sight: sight facts for round exports, for building the Tier 1 pack and for checks.
//!
//! usage: r6-sight <levels dir> <out dir> <export.json | @list.txt>...
//!        r6-sight --serve <levels dir>    reads export paths from stdin, one per line, and writes one line of facts
//!                                         per path (`null` when its map has no level, `{"error": …}` on failure);
//!                                         keeps the last level loaded (for the Tier 1 pack builder)
//!        r6-sight --plan <levels dir> <out dir> [--floors calibration.json] [Map...]
//!        r6-sight --simple <levels dir> <out dir> [--floors calibration.json] [--edits edits.json] [Map...]
//!                                         the simple plans (flat, building only) and their class grids, edits applied
//!        r6-sight --minimal ...             the same, walls straightened, with windows, soft walls and hatches only
//!        r6-sight --vector <plans dir> <levels dir>  adds each floor's shapes (vector::clean_vector) to a --minimal plans.json, from
//!                                         the level and the class grids as they are now (after edits or the outdoor pass)
//!                                         floor plans of each level (all when no map is named): one PNG per
//!                                         floor and `plans.json` (r6-dissect's calibration format)
//! Writes `<out>/<export name>.sight.json` per round. Rounds are grouped by map so each level loads once.

use r6_sight::{facts, level, nav};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Instant;

fn serve(levels: &Path) {
    use std::io::{BufRead, Write};
    let mut cache: Option<(PathBuf, level::Level, nav::Nav)> = None;
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let path = line.trim();
        if path.is_empty() { continue; }
        let res: Result<Value, String> = (|| {
            let d: Value = serde_json::from_str(&std::fs::read_to_string(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            let map = d["map"]["name"].as_str().unwrap_or("");
            let Some(lp) = level::find(levels, map) else { return Ok(Value::Null) };
            if cache.as_ref().is_none_or(|c| c.0 != lp) {
                let l = level::load(&lp)?;
                let n = nav::Nav::build(&l);
                cache = Some((lp, l, n));
            }
            let (_, l, n) = cache.as_ref().unwrap();
            Ok(facts(l, n, &d))
        })();
        let v = res.unwrap_or_else(|e| serde_json::json!({ "error": e }));
        if writeln!(out, "{v}").and_then(|_| out.flush()).is_err() { break; }
    }
}

fn vector(dir: &Path, levels: &Path) {
    let index_path = dir.join("plans.json");
    let mut index: Value = serde_json::from_str(&std::fs::read_to_string(&index_path).expect("plans.json")).expect("plans.json");
    let stems: Vec<String> = index["maps"].as_object().map(|m| m.keys().cloned().collect()).unwrap_or_default();
    for stem in stems {
        let Some(path) = r6_sight::level::find(levels, &stem) else { eprintln!("{stem}: no level"); continue };
        let level = r6_sight::level::load(&path).expect("level");
        let n = index["maps"][&stem]["floors"].as_array().map(|f| f.len()).unwrap_or(0);
        for i in 0..n {
            let f = &index["maps"][&stem]["floors"][i];
            let Some(classes) = f["classes"].as_str() else { continue };
            let dec = png::Decoder::new(std::io::BufReader::new(std::fs::File::open(dir.join(classes)).expect("class grid")));
            let mut r = dec.read_info().expect("png");
            let mut buf = vec![0; r.output_buffer_size()];
            let info = r.next_frame(&mut buf).expect("png");
            let (w, h) = (info.width as usize, info.height as usize);
            let cls: Vec<u8> = (0..w * h).map(|k| buf[(k / w) * info.line_size + k % w]).collect();
            let num = |v: &Value| v.as_f64().unwrap_or(0.0) as f32;
            let sppm = r6_sight::plan::SPPM;
            let s = r6_sight::plan::Simple { name: String::new(), lo: None, hi: None, base: num(&f["base"]), width: w, height: h,
                x0: -num(&f["offset"][0]) / sppm, y0: num(&f["offset"][1]) / sppm, cls };
            index["maps"][&stem]["floors"][i]["vector"] = r6_sight::vector::clean_vector(&level, &s);
        }
        eprintln!("{stem}: {n} floors");
    }
    std::fs::write(&index_path, index.to_string()).expect("plans.json");
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() >= 4 && (args[1] == "--plan" || args[1] == "--simple" || args[1] == "--minimal") {
        plans(&args[2..], if args[1] == "--plan" { 0 } else if args[1] == "--simple" { 1 } else { 2 });
        return;
    }
    if args.len() == 4 && args[1] == "--vector" {
        vector(Path::new(&args[2]), Path::new(&args[3]));
        return;
    }
    if args.len() == 3 && args[1] == "--serve" {
        serve(Path::new(&args[2]));
        return;
    }
    if args.len() < 4 {
        eprintln!("usage: r6-sight <levels dir> <out dir> <export.json>...");
        std::process::exit(2);
    }
    let levels = PathBuf::from(&args[1]);
    let out = PathBuf::from(&args[2]);
    std::fs::create_dir_all(&out).ok();
    // group by map: read each file's map name cheaply
    let mut by: BTreeMap<String, Vec<(PathBuf, Value)>> = BTreeMap::new();
    let mut skipped = 0;
    // "@list.txt": one export path per line
    let mut files: Vec<String> = Vec::new();
    for a in &args[3..] {
        match a.strip_prefix('@') {
            Some(l) => files.extend(std::fs::read_to_string(l).unwrap_or_default().lines().map(|x| x.trim().to_string()).filter(|x| !x.is_empty())),
            None => files.push(a.clone()),
        }
    }
    for a in &files {
        let p = PathBuf::from(a);
        let Ok(text) = std::fs::read_to_string(&p) else { skipped += 1; continue };
        let Ok(d) = serde_json::from_str::<Value>(&text) else { skipped += 1; continue };
        let map = d["map"]["name"].as_str().unwrap_or("").to_string();
        by.entry(map).or_default().push((p, d));
    }
    let mut done = 0;
    for (map, rounds) in by {
        let Some(path) = level::find(&levels, &map) else {
            eprintln!("{map}: no level built ({} rounds)", rounds.len());
            skipped += rounds.len();
            continue;
        };
        let t0 = Instant::now();
        let lv = match level::load(&path) { Ok(l) => l, Err(e) => { eprintln!("{map}: {e}"); continue } };
        let t1 = Instant::now();
        let nv = nav::Nav::build(&lv);
        eprintln!("{map}: level {} triangles, {} panels in {:.1}s; nav {} cells in {:.1}s",
            lv.solid.len(), lv.panels.len(), (t1 - t0).as_secs_f32(), nv.cells.len(), t1.elapsed().as_secs_f32());
        for (p, d) in rounds {
            let t = Instant::now();
            if std::env::var("R6_SIGHT_DEBUG").is_ok() { debug(&lv, &d); }
            if std::env::var("R6_SIGHT_STATS").is_ok() { stats(&lv, &d); continue; }
            if std::env::var("R6_SIGHT_LINKS").is_ok() {
                for l in r6_sight::space::links(&nv, &d) {
                    let f = nv.field(l.a, 3000);
                    println!("LINK {} {}", l.both, if f[l.b as usize] == u32::MAX { -1 } else { f[l.b as usize] as i64 });
                }
                continue;
            }
            let f = facts(&lv, &nv, &d);
            let name = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            std::fs::write(out.join(format!("{name}.sight.json")), f.to_string()).ok();
            done += 1;
            eprintln!("  {} {:.2}s", Path::new(&name).display(), t.elapsed().as_secs_f32());
        }
    }
    eprintln!("{done} rounds, {skipped} skipped");
}

/// For each fight with a hit: what blocks each side's eye from the other's body at its start.
fn debug(lv: &level::Level, d: &Value) {
    use r6_sight::round::{body, eye, Round};
    let r = Round::new(d, lv);
    for du in d["duels"].as_array().cloned().unwrap_or_default() {
        let s = du["sides"].as_array().cloned().unwrap_or_default();
        if s.len() != 2 || !s.iter().any(|x| x["result"].as_str() == Some("won")) { continue; }
        let t = du["start"]["time"].as_f64().unwrap_or(0.0) as f32;
        let (Some(i), Some(j)) = (r.index(s[0]["username"].as_str().unwrap_or("")), r.index(s[1]["username"].as_str().unwrap_or(""))) else { continue };
        let (Some(a), Some(b)) = (r.tracks[i].at(t), r.tracks[j].at(t)) else { eprintln!("    t {t:.1}: no sample"); continue };
        let what: Vec<&str> = body(&b).iter().map(|&p| r.blocker(lv, eye(&a), p, t)).collect();
        let (e, q) = (eye(&a), body(&b)[0]);
        let hit = lv.solid.first_hit_at(e, q).map(|(h, k)| (h * q.sub(e).len(), lv.names[lv.solid.tags[k] as usize].clone()));
        let down = lv.solid.first_hit(a.p.add(r6_sight::geom::v3(0.0, 0.0, 1.0)), a.p.sub(r6_sight::geom::v3(0.0, 0.0, 3.0))).map(|h| 1.0 - h * 4.0);
        let up = lv.solid.first_hit(a.p.add(r6_sight::geom::v3(0.0, 0.0, 0.2)), a.p.add(r6_sight::geom::v3(0.0, 0.0, 5.0))).map(|h| 0.2 + h * 4.8);
        if let Some((h, k)) = lv.solid.first_hit_at(e, q) {
            let tr = lv.solid.tri(k);
            let p = e.add(q.sub(e).mul(h));
            let nrm = tr[1].sub(tr[0]).cross(tr[2].sub(tr[0])).norm();
            let near = d["holes"].as_array().map(|hs| hs.iter().filter(|x| {
                let o = &x["origin"]; let (ox, oy, oz) = (o["x"].as_f64().unwrap_or(0.0) as f32, o["y"].as_f64().unwrap_or(0.0) as f32, o["z"].as_f64().unwrap_or(0.0) as f32);
                ((ox - p.x).powi(2) + (oy - p.y).powi(2) + (oz - p.z).powi(2)).sqrt() < 1.5
            }).count()).unwrap_or(0);
            eprintln!("      at ({:.2},{:.2},{:.2}) n ({:.2},{:.2},{:.2}) tri {:?} holes within 1.5 m: {near}", p.x, p.y, p.z, nrm.x, nrm.y, nrm.z, tr.iter().map(|v| (v.x * 100.0).round() / 100.0).collect::<Vec<_>>());
        }
        eprintln!("      first hit at {hit:?} m of {:.1}; floor under a at {down:?}, ceiling {up:?}; a ({:.1},{:.1})", q.sub(e).len(), a.p.x, a.p.y);
        eprintln!("    t {t:6.1} d {:5.1} stance {:.1}/{:.1} z {:.2}/{:.2}: {:?}", du["distance"].as_f64().unwrap_or(0.0), a.stance, b.stance, a.p.z, b.p.z, what);
    }
}

/// Fights with a hit: how many have each side in sight of the other at the start, on the parser's straight line
/// (eye to eye) and on the tolerant check.
fn stats(lv: &level::Level, d: &Value) {
    use r6_sight::round::{body, eye, Round};
    let r = Round::new(d, lv);
    let (mut n, mut strict, mut tol, mut tol_any) = (0, 0, 0, 0);
    for du in d["duels"].as_array().cloned().unwrap_or_default() {
        let s = du["sides"].as_array().cloned().unwrap_or_default();
        if s.len() != 2 { continue; }
        let t = du["start"]["time"].as_f64().unwrap_or(0.0) as f32;
        for k in 0..2 {
            if s[k]["hits"].as_i64().unwrap_or(0) == 0 { continue; }
            let (Some(i), Some(j)) = (r.index(s[k]["username"].as_str().unwrap_or("")), r.index(s[1 - k]["username"].as_str().unwrap_or(""))) else { continue };
            let (Some(a), Some(b)) = (r.tracks[i].at(t), r.tracks[j].at(t)) else { continue };
            n += 1;
            if body(&b).iter().any(|&p| r.clear(lv, eye(&a), p, t)) { strict += 1; }
            let ln = r.tracks[i].lean_at(t);
            if ln != 0 {
                let y = a.yaw.to_radians();
                let side = r6_sight::geom::v3(-y.sin(), y.cos(), 0.0).mul(0.4 * ln as f32);
                let e = eye(&a).sub(r6_sight::geom::v3(0.0, 0.0, 0.1));
                let c = |o: r6_sight::geom::V3| body(&b).iter().any(|&p| r.clear(lv, o, p, t)) as u8;
                println!("LEAN {} {} {}", c(eye(&a)), c(e.add(side)), c(e.sub(side)));
            }
            if r.sees(lv, i, j, t) { tol += 1; }
            if (-4..=4).any(|q| r.sees(lv, i, j, t + q as f32 * 0.1)) { tol_any += 1; } else {
                let w = r.blocker(lv, eye(&a), body(&b)[0], t);
                println!("FAIL {} {:.1} {:.1}", if w.starts_with("solid") { lv.names[lv.solid.tags[lv.solid.first_hit_at(eye(&a), body(&b)[0]).map(|x| x.1).unwrap_or(0)] as usize].split(' ').next().unwrap_or("") } else { w }, du["distance"].as_f64().unwrap_or(0.0), (a.p.z - b.p.z).abs());
            }
        }
    }
    println!("STATS {n} {strict} {tol} {tol_any}");
}

/// `--plan`: floor plans for the named levels (or all), with the floors of r6-dissect's calibration where it has the map.
fn plans(args: &[String], style: u8) {
    use r6_sight::plan;
    let levels = PathBuf::from(&args[0]);
    let out = PathBuf::from(&args[1]);
    let mut cal: Value = Value::Null;
    let mut maps: Vec<String> = Vec::new();
    let mut edits: Value = Value::Null;
    let mut i = 2;
    while i < args.len() {
        if args[i] == "--edits" && i + 1 < args.len() {
            edits = serde_json::from_str(&std::fs::read_to_string(&args[i + 1]).expect("edits")).expect("edits json");
            i += 2;
        } else if args[i] == "--floors" && i + 1 < args.len() {
            cal = serde_json::from_str(&std::fs::read_to_string(&args[i + 1]).expect("calibration")).expect("calibration json");
            i += 2;
        } else { maps.push(args[i].clone()); i += 1; }
    }
    let mut files: Vec<PathBuf> = std::fs::read_dir(&levels).expect("levels dir").flatten().map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "glb")).collect();
    files.sort();
    if !maps.is_empty() { files.retain(|p| maps.iter().any(|m| level::find(&levels, m).as_ref() == Some(p))); }
    std::fs::create_dir_all(&out).ok();
    let index_path = out.join("plans.json");
    let mut index: Value = std::fs::read_to_string(&index_path).ok().and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({ "maps": {} }));
    for f in files {
        let t = Instant::now();
        let l = match level::load(&f) { Ok(l) => l, Err(e) => { eprintln!("{}: {e}", f.display()); continue; } };
        let stem = f.file_stem().unwrap().to_string_lossy().to_string();
        let key = level::norm(&stem);
        let storeys: Vec<plan::Storey> = cal["maps"].as_object()
            .and_then(|m| m.iter().find(|(k, _)| level::norm(k) == key || level::norm(k).starts_with(&key) || key.starts_with(&level::norm(k))))
            .map(|(_, v)| v["floors"].as_array().cloned().unwrap_or_default().iter().map(|fl| plan::Storey {
                name: fl["name"].as_str().unwrap_or("").to_string(),
                lo: fl["z"][0].as_f64().map(|x| x as f32),
                hi: fl["z"][1].as_f64().map(|x| x as f32),
            }).collect())
            .unwrap_or_default();
        let dir = out.join(stem.to_lowercase());
        std::fs::create_dir_all(&dir).ok();
        let mut floors = Vec::new();
        if style > 0 {
            // edits: { "<map stem lower>/<floor n>": [ops] }, as the plan editor saves them
            for (n, mut p) in (if style == 1 { plan::draw_simple_all(&l, Some(storeys)) } else { plan::draw_minimal_all(&l, Some(storeys)) }).into_iter().enumerate() {
                if let Some(ops) = edits[format!("{}{}/{}", if style == 2 { "min-" } else { "" }, stem.to_lowercase(), n)].as_array() { p.apply(ops); }
                let file = format!("{}/{}.png", stem.to_lowercase(), n);
                let classes = format!("{}/{}.cls.png", stem.to_lowercase(), n);
                std::fs::write(out.join(&file), p.image_png()).expect("png write");
                std::fs::write(out.join(&classes), p.class_png()).expect("png write");
                floors.push(p.entry(&file, &classes));
            }
            eprintln!("{stem}: {} floors in {:.1} s", floors.len(), t.elapsed().as_secs_f32());
            index["maps"][stem.clone()] = serde_json::json!({ "level": l.map, "floors": floors });
            continue;
        }
        for (n, p) in plan::draw_all(&l, Some(storeys)).iter().enumerate() {
            let file = format!("{}/{}.png", stem.to_lowercase(), n);
            std::fs::write(out.join(&file), p.png()).expect("png write");
            floors.push(plan::entry(p, &file));
        }
        eprintln!("{stem}: {} floors in {:.1} s", floors.len(), t.elapsed().as_secs_f32());
        index["maps"][stem.clone()] = serde_json::json!({ "level": l.map, "floors": floors });
    }
    index["_about"] = serde_json::json!({
        "description": "Floor plans drawn by r6-sight from levels built with r6-maps: our drawings, no game files. Transform as in r6-dissect's maps/calibration.json.",
        "formula": "px = matrix[0][0]*x + matrix[0][1]*y + offset[0]; py = matrix[1][0]*x + matrix[1][1]*y + offset[1]",
    });
    std::fs::write(&index_path, serde_json::to_string_pretty(&index).unwrap()).expect("plans.json");
}
