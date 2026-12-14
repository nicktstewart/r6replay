//! r6-sight: sight facts for round exports, for building the Tier 1 pack and for checks.
//!
//! usage: r6-sight <levels dir> <out dir> <export.json | @list.txt>...
//!        r6-sight --serve <levels dir>    reads export paths from stdin, one per line, and writes one line of facts
//!                                         per path (`null` when its map has no level, `{"error": …}` on failure);
//!                                         keeps the last level loaded (for the Tier 1 pack builder)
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

fn main() {
    let args: Vec<String> = std::env::args().collect();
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
