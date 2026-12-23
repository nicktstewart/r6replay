//! A level built by r6-maps (`<levels>/<Map>.glb` and `<Map>.json`): its solid triangles in a BVH, the panels of
//! soft walls and hatches (the game makes their plaster and boards as it plays, so the level holds only their
//! frames and the panels' bounds), and the destruction inputs' sizes.
//!
//! What blocks sight here: the structure and ground (walls, floors, stairs, terrain), plates and furniture. What
//! does not: glass, railings (balusters), decor, and the studs and joists of soft walls and hatches, which stand in
//! for the panels instead. glTF is Y up: r6-maps writes the replay's (x, y, z) as (x, z, -y).

use crate::geom::{v3, Aabb, Bvh, Tri, V3};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

pub struct Panel {
    pub entity: u64,
    pub bb: Aabb,
    pub hatch: bool,
}

#[derive(Clone, Copy)]
pub struct Input {
    /// the input's reach in metres at scale 1: its radius, or its box's largest half size
    pub reach: f32,
    /// half sizes across and up of what it cuts out of a flat face
    pub half: (f32, f32),
    pub strength: f32,
    /// a hard breach (Exothermic, Hard Breach, S.E.L.M.A.): its box's half sizes and offset on the cut's axes
    pub breach: Option<([f32; 3], [f32; 3])>,
}

pub struct Level {
    pub map: String,
    pub solid: Bvh,
    /// the glTF node names, indexed by the BVH's tags
    pub names: Vec<String>,
    /// upward faces of the structure, ground and plates: where a player can stand
    pub floors: Vec<Tri>,
    pub panels: Vec<Panel>,
    pub inputs: HashMap<u64, Input>,
    /// the building's extent: the panels' bounds
    pub building: Aabb,
    /// every breakable's bounds by shape (`wall`, `hatch`, `floor`, `window`, `railing`, ...), for floor plans
    pub shapes: Vec<(String, Aabb)>,
}

/// Map names compared loosely: "BorderY10" (replay), "Border" and "Calypso-Casino" agree.
pub fn norm(name: &str) -> String {
    let s: String = name.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_lowercase();
    match s.rfind('y') {
        Some(i) if i > 0 && i + 1 < s.len() && s[i + 1..].chars().all(|c| c.is_ascii_digit()) => s[..i].to_string(),
        _ => s,
    }
}

/// The level file for a replay map name, if one was built.
pub fn find(dir: &Path, map: &str) -> Option<PathBuf> {
    let want = norm(map);
    if want.is_empty() { return None; }
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let p = e.path();
        if p.extension().is_some_and(|x| x == "glb") {
            let stem = p.file_stem()?.to_string_lossy().to_string();
            let n = norm(&stem);
            // "Kafe-Dostoyevsky" for the replay's "Kafe", "Bartlett-University" for "Bartlett"
            if n == want || n.starts_with(&want) || want.starts_with(&n) {
                return Some(p);
            }
        }
    }
    None
}

enum Kind {
    Solid,
    Floor,
    Skip,
}

fn kind(name: &str, trees: bool) -> Kind {
    let n = name.to_lowercase();
    let skip = ["breakable:wall", "breakable:hatch", "breakable:window", "breakable:railing", "breakable:decor", "decor", "decal"];
    if skip.iter().any(|s| n.starts_with(s)) { return Kind::Skip; }
    // trees (r6-maps format 12): they block sight, but leaves are no floor, and a plan leaves them out
    if n.starts_with("foliage") { return if trees { Kind::Solid } else { Kind::Skip }; }
    if n.starts_with("breakable:object") { return Kind::Solid; }
    // upright surfaces the game makes: low walls beside stairs, skirting (r6-maps format 16)
    if n.starts_with("sheet") { return Kind::Solid; }
    // structure, ground and plates: solid, and their upward faces are floors
    Kind::Floor
}

fn read_glb(path: &Path) -> Result<(Value, Vec<u8>), String> {
    let b = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if b.len() < 20 || &b[0..4] != b"glTF" { return Err("not a binary glTF".into()); }
    let jl = u32::from_le_bytes(b[12..16].try_into().unwrap()) as usize;
    let json: Value = serde_json::from_slice(&b[20..20 + jl]).map_err(|e| e.to_string())?;
    let mut off = 20 + jl;
    let mut bin = Vec::new();
    while off + 8 <= b.len() {
        let cl = u32::from_le_bytes(b[off..off + 4].try_into().unwrap()) as usize;
        let ty = &b[off + 4..off + 8];
        if ty == b"BIN\0" { bin = b[off + 8..off + 8 + cl].to_vec(); break; }
        off += 8 + cl;
    }
    Ok((json, bin))
}

fn accessor<'a>(j: &Value, bin: &'a [u8], i: usize) -> (&'a [u8], usize, u64) {
    let a = &j["accessors"][i];
    let v = &j["bufferViews"][a["bufferView"].as_u64().unwrap_or(0) as usize];
    let start = v["byteOffset"].as_u64().unwrap_or(0) as usize + a["byteOffset"].as_u64().unwrap_or(0) as usize;
    let len = v["byteLength"].as_u64().unwrap_or(0) as usize;
    (&bin[start..(start + len).min(bin.len())], a["count"].as_u64().unwrap_or(0) as usize, a["componentType"].as_u64().unwrap_or(0))
}

fn f(v: &Value) -> f32 { v.as_f64().unwrap_or(0.0) as f32 }
fn p3(v: &Value) -> V3 { v3(f(&v[0]), f(&v[1]), f(&v[2])) }

pub fn load(path: &Path) -> Result<Level, String> { load_with(path, true) }

/// The level without its trees, for floor plans: their canopies are not walls.
pub fn load_without_trees(path: &Path) -> Result<Level, String> { load_with(path, false) }

fn load_with(path: &Path, trees: bool) -> Result<Level, String> {
    let (j, bin) = read_glb(path)?;
    let mut solid: Vec<Tri> = Vec::new();
    let mut floors: Vec<Tri> = Vec::new();
    let mut tags: Vec<u32> = Vec::new();
    let mut names: Vec<String> = Vec::new();
    let nodes = j["nodes"].as_array().cloned().unwrap_or_default();
    for n in &nodes {
        let Some(mi) = n["mesh"].as_u64() else { continue };
        let tag = names.len() as u32;
        names.push(n["name"].as_str().unwrap_or("").to_string());
        let k = kind(n["name"].as_str().unwrap_or(""), trees);
        if matches!(k, Kind::Skip) { continue; }
        // column-major 4x4
        let m: Vec<f32> = n["matrix"].as_array().map(|a| a.iter().map(f).collect()).unwrap_or_else(|| vec![1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.]);
        let tf = |x: f32, y: f32, z: f32| -> V3 {
            let gx = m[0] * x + m[4] * y + m[8] * z + m[12];
            let gy = m[1] * x + m[5] * y + m[9] * z + m[13];
            let gz = m[2] * x + m[6] * y + m[10] * z + m[14];
            v3(gx, -gz, gy) // glTF (x, z, -y) back to the replay's (x, y, z)
        };
        for prim in j["meshes"][mi as usize]["primitives"].as_array().cloned().unwrap_or_default() {
            let (pb, pc, pt) = accessor(&j, &bin, prim["attributes"]["POSITION"].as_u64().unwrap_or(0) as usize);
            let pts: Vec<V3> = (0..pc).map(|i| {
                // r6-maps format 13 writes whole numbers (0 to 65535 across the mesh, 8 bytes a vertex); before, floats
                let r = |k: usize| if pt == 5123 {
                    u16::from_le_bytes([pb[i * 8 + k * 2], pb[i * 8 + k * 2 + 1]]) as f32 / 65535.0
                } else {
                    f32::from_le_bytes(pb[i * 12 + k * 4..i * 12 + k * 4 + 4].try_into().unwrap())
                };
                tf(r(0), r(1), r(2))
            }).collect();
            let Some(ii) = prim["indices"].as_u64() else { continue };
            let (ib, ic, ct) = accessor(&j, &bin, ii as usize);
            let idx: Vec<usize> = (0..ic).map(|i| match ct {
                5125 => u32::from_le_bytes(ib[i * 4..i * 4 + 4].try_into().unwrap()) as usize,
                5123 => u16::from_le_bytes(ib[i * 2..i * 2 + 2].try_into().unwrap()) as usize,
                _ => ib[i] as usize,
            }).collect();
            for t in idx.chunks_exact(3) {
                let tri = [pts[t[0]], pts[t[1]], pts[t[2]]];
                if matches!(k, Kind::Floor) {
                    let nrm = tri[1].sub(tri[0]).cross(tri[2].sub(tri[0])).norm();
                    if nrm.z.abs() > 0.8 { floors.push(tri); }
                }
                solid.push(tri);
                tags.push(tag);
            }
        }
    }
    let ex = &j["asset"]["extras"]["r6maps"];
    let mut panels = Vec::new();
    let mut building = Aabb::empty();
    let mut shapes = Vec::new();
    for p in ex["panels"].as_array().cloned().unwrap_or_default() {
        let shape = p["shape"].as_str().unwrap_or("");
        let bb = Aabb { min: p3(&p["min"]), max: p3(&p["max"]) };
        building.join(&bb);
        shapes.push((shape.to_string(), bb));
        if shape != "wall" && shape != "hatch" { continue; }
        let entity = p["entity"].as_str().and_then(|s| s.parse().ok()).or(p["entity"].as_u64()).unwrap_or(0);
        // a panel's box is its plaster's bounds: give the thin side a few centimetres so rays cannot slip by
        let mut bb = bb;
        for a in 0..3 {
            let (lo, hi) = (bb.min.axis(a), bb.max.axis(a));
            if hi - lo < 0.06 {
                let c = (lo + hi) / 2.0;
                match a { 0 => { bb.min.x = c - 0.03; bb.max.x = c + 0.03; } 1 => { bb.min.y = c - 0.03; bb.max.y = c + 0.03; } _ => { bb.min.z = c - 0.03; bb.max.z = c + 0.03; } }
            }
        }
        panels.push(Panel { entity, bb, hatch: shape == "hatch" });
    }
    let mut inputs = HashMap::new();
    if let Some(m) = ex["inputs"].as_object() {
        for (k, v) in m {
            let Ok(id) = k.parse::<u64>() else { continue };
            let radius = f(&v["radius"]);
            let boxr = v["box"].as_array().map(|a| a.iter().map(f).fold(0.0f32, f32::max)).unwrap_or(0.0);
            let strength = v["strength"].as_array().and_then(|a| a.first()).map(f).unwrap_or(0.0);
            let half = v["box"].as_array().filter(|a| a.len() > 1).map(|a| (f(&a[0]), f(&a[1]))).unwrap_or((radius, radius));
            let three = |k: &str| v[k].as_array().filter(|a| a.len() == 3).map(|a| [f(&a[0]), f(&a[1]), f(&a[2])]);
            let breach = three("box").filter(|_| (1e6..1e8).contains(&strength)).map(|b| (b, three("offset").unwrap_or_default()));
            inputs.insert(id, Input { reach: radius.max(boxr), half, strength, breach });
        }
    }
    let map = ex["map"].as_str().unwrap_or("").to_string();
    Ok(Level { map, solid: Bvh::new(solid, tags), names, floors, panels, inputs, building, shapes })
}

#[cfg(test)]
mod tests {
    use super::norm;
    #[test]
    fn names_match() {
        assert_eq!(norm("BorderY10"), norm("Border"));
        assert_eq!(norm("ClubHouseY10"), norm("Clubhouse"));
        assert_eq!(norm("NighthavenLabsY10"), norm("Nighthaven-Labs"));
        assert_eq!(norm("EmeraldPlainsY11"), "emeraldplains");
    }
}
