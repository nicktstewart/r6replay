//! Floor plans drawn from a level: for each floor, the view down from a cut 1.2 m over its floor, as an architect's
//! plan. Walls the cut passes through are solid; under the cut, the first surface is shaded by its height against
//! the floor (lower is darker, so drops, stairwells and the floor below read; higher is lighter, so stairs up read);
//! surfaces with a roof over them are indoors. Soft walls, hatches, breakable floors, windows, railings and
//! furniture are drawn from their own parts.
//!
//! The plan is our drawing, not the game's data: an image of lines and flat colours, which the web viewer can serve
//! in place of third-party floor plans. Its transform matches `maps/calibration.json` of r6-dissect.

use crate::geom::{Aabb, Tri, V3};
use crate::level::Level;

/// Bumped when plans are drawn differently: cached plans of an older version are drawn again.
pub const VERSION: u32 = 6;

/// Pixels per metre.
pub const PPM: f32 = 20.0;
/// Cut heights over the floor: walls, then furniture and railings (lower, so desks and banisters show).
const CUT: f32 = 1.2;
const CUT_LOW: f32 = 0.8;
/// How far round the building the plan reaches.
const MARGIN: f32 = 14.0;

#[derive(Clone, Debug)]
pub struct Storey {
    pub name: String,
    /// the replay z range of the floor, [lo, hi); None is open
    pub lo: Option<f32>,
    pub hi: Option<f32>,
}

pub struct Plan {
    pub name: String,
    pub lo: Option<f32>,
    pub hi: Option<f32>,
    /// the floor's height (the most floor area in its range)
    pub base: f32,
    pub width: usize,
    pub height: usize,
    /// world x of the left edge and y of the top edge
    pub x0: f32,
    pub y0: f32,
    pub rgba: Vec<u8>,
    /// the pixels of the floor's indoor area (roofed floor at its height): left, top, right, bottom
    pub indoor: Option<(usize, usize, usize, usize)>,
}

impl Plan {
    /// The plan as a PNG file.
    pub fn png(&self) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, self.width as u32, self.height as u32);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            enc.set_compression(png::Compression::Best);
            let mut w = enc.write_header().expect("png header");
            w.write_image_data(&self.rgba).expect("png data");
        }
        out
    }

    /// Keeps the pixels from (i0, j0) to (i1, j1) (inclusive).
    pub fn crop(&mut self, (i0, j0, i1, j1): (usize, usize, usize, usize)) {
        let (i1, j1) = (i1.min(self.width - 1), j1.min(self.height - 1));
        let w = i1 + 1 - i0;
        let mut out = Vec::with_capacity(w * (j1 + 1 - j0) * 4);
        for j in j0..=j1 { out.extend_from_slice(&self.rgba[(j * self.width + i0) * 4..(j * self.width + i1 + 1) * 4]); }
        self.rgba = out;
        self.x0 += i0 as f32 / PPM;
        self.y0 -= j0 as f32 / PPM;
        self.width = w;
        self.height = j1 + 1 - j0;
        self.indoor = None;
    }

    /// `[[PPM, 0], [0, -PPM]]` and the offset, as in r6-dissect's `maps/calibration.json`.
    pub fn transform(&self) -> ([[f32; 2]; 2], [f32; 2]) { ([[PPM, 0.0], [0.0, -PPM]], [-self.x0 * PPM, self.y0 * PPM]) }
}

/// Every floor of a level in one frame (the site building and 8 m round it): the given floors, else found ones.
pub fn draw_all(level: &Level, storeys: Option<Vec<Storey>>) -> Vec<Plan> {
    let mut storeys = storeys.filter(|s| !s.is_empty()).unwrap_or_else(|| auto_storeys(level));
    // per map: the top floor of Skyscraper and Theme Park is the roof; Skyscraper's upstairs is on two levels
    let map = crate::level::norm(&level.map);
    if (map == "skyscraper" || map == "themepark") && storeys.len() > 2 {
        if let Some(top) = storeys.last_mut() { top.name = "Roof".into(); }
    }
    let split = |i: usize| (map == "skyscraper" && i == 1).then_some(5.5);
    // the floors at once, one thread each
    let mut drawn: Vec<Plan> = std::thread::scope(|sc| {
        let jobs: Vec<_> = storeys.iter().enumerate().map(|(i, s)| sc.spawn(move || match split(i) {
            Some(alt) => draw_split(level, s, alt),
            None => draw(level, s),
        })).collect();
        jobs.into_iter().map(|j| j.join().expect("plan thread")).collect()
    });
    // the site building and 8 m round it, more where the map's bounds say; then the bounds' cuts, and the frame
    // drawn in to what is left
    let bounds = bounds(&level.map);
    let grow = bounds.as_ref().map_or([0.0; 4], |b| b.grow);
    let pad = |m: f32| ((8.0 + m) * PPM) as usize;
    let frame = drawn.iter().filter_map(|p| p.indoor).reduce(|a, b| (a.0.min(b.0), a.1.min(b.1), a.2.max(b.2), a.3.max(b.3)))
        .map(|(a, b, c, d)| (a.saturating_sub(pad(grow[3])), b.saturating_sub(pad(grow[0])), c + pad(grow[1]), d + pad(grow[2])));
    if let Some(fr) = frame { for p in &mut drawn { p.crop(fr); } }
    if let (Some(bd), Some(first)) = (bounds.filter(|b| !b.cut.is_empty()), drawn.first()) {
        let (w, h, x0, y0) = (first.width, first.height, first.x0, first.y0);
        let mut out = vec![false; w * h];
        for poly in &bd.cut {
            let pts: Vec<(f32, f32)> = poly.iter().map(|&(x, y)| ((x - x0) * PPM, (y0 - y) * PPM)).collect();
            for j in 0..h {
                let yc = j as f32 + 0.5;
                let mut xs: Vec<f32> = Vec::new();
                for k in 0..pts.len() {
                    let (a, c) = (pts[k], pts[(k + 1) % pts.len()]);
                    if (a.1 <= yc) != (c.1 <= yc) { xs.push(a.0 + (yc - a.1) / (c.1 - a.1) * (c.0 - a.0)); }
                }
                xs.sort_by(f32::total_cmp);
                for p in xs.chunks_exact(2) {
                    let (i0, i1) = ((p[0] - 0.5).ceil().max(0.0) as usize, ((p[1] - 0.5).floor().max(-1.0) + 1.0).min(w as f32) as usize);
                    for i in i0..i1 { out[j * w + i] = true; }
                }
            }
        }
        for p in &mut drawn {
            for ix in 0..w * h { if out[ix] { p.rgba[ix * 4..ix * 4 + 4].copy_from_slice(&[BG.0, BG.1, BG.2, 255]); } }
        }
        let (mut l, mut t, mut r, mut b) = (w, h, 0, 0);
        for j in 0..h { for i in 0..w { if !out[j * w + i] { l = l.min(i); r = r.max(i); t = t.min(j); b = b.max(j); } } }
        if l <= r && t <= b { for p in &mut drawn { p.crop((l, t, r, b)); } }
    }
    drawn
}

/// A map's bounds (sight/bounds.json, drawn by hand and straightened by scripts/import-bounds.mjs): metres to show
/// past the usual frame (north, east, south, west) and the areas cut away, in world x and y.
pub struct Bounds { pub grow: [f32; 4], pub cut: Vec<Vec<(f32, f32)>> }

pub fn bounds(map: &str) -> Option<Bounds> {
    static ALL: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
    let all = ALL.get_or_init(|| serde_json::from_str(include_str!("../bounds.json")).unwrap_or_default());
    let key = crate::level::norm(map);
    let (_, v) = all.as_object()?.iter().find(|(k, _)| crate::level::norm(k) == key)?;
    let f = |v: &serde_json::Value| v.as_f64().unwrap_or(0.0) as f32;
    let grow = v["grow"].as_array().map_or([0.0; 4], |g| [0, 1, 2, 3].map(|i| g.get(i).map_or(0.0, f)));
    let cut = v["cut"].as_array().map_or(Vec::new(), |c| c.iter().map(|p| p.as_array().map_or(Vec::new(), |pts| pts.iter().map(|q| (f(&q[0]), f(&q[1]))).collect())).collect());
    Some(Bounds { grow, cut })
}

/// A plan's entry in `plans.json` (r6-dissect's calibration format, plus the floor's height and size).
pub fn entry(p: &Plan, file: &str) -> serde_json::Value {
    let (m, o) = p.transform();
    serde_json::json!({ "name": p.name, "file": file, "z": [p.lo, p.hi], "base": (p.base * 100.0).round() / 100.0,
        "matrix": m, "offset": o, "width": p.width, "height": p.height })
}

// ------------------------------------------------------------------ storeys

fn area_xy(t: &Tri) -> f32 { ((t[1].x - t[0].x) * (t[2].y - t[0].y) - (t[2].x - t[0].x) * (t[1].y - t[0].y)).abs() / 2.0 }
fn inside_xy(bb: &Aabb, p: V3) -> bool { p.x >= bb.min.x && p.x <= bb.max.x && p.y >= bb.min.y && p.y <= bb.max.y }

/// The site building: the soft walls' and hatches' bounds (other buildings have none), else every breakable's.
pub fn site(level: &Level) -> Aabb {
    let mut bb = Aabb::empty();
    for p in &level.panels { bb.join(&p.bb); }
    if bb.min.x > bb.max.x { level.building } else { bb }
}

/// Floor area inside the building by height, in 10 cm bins from `z0`.
fn histogram(level: &Level) -> (f32, Vec<f32>) {
    let bb = site(level);
    let (z0, z1) = (bb.min.z - 2.0, bb.max.z + 2.0);
    let mut h = vec![0f32; ((z1 - z0) / 0.1).ceil().max(1.0) as usize + 1];
    for t in &level.floors {
        let c = t[0].add(t[1]).add(t[2]).mul(1.0 / 3.0);
        if !inside_xy(&bb, c) || c.z < z0 || c.z > z1 { continue; }
        // indoor floor only: something over it within 8 m (courtyards and roofs do not count)
        if !level.solid.blocked(c.add(crate::geom::v3(0.0, 0.0, 0.3)), c.add(crate::geom::v3(0.0, 0.0, 8.0))) { continue; }
        h[((c.z - z0) / 0.1) as usize] += area_xy(t);
    }
    (z0, h)
}

/// The floor's height in [lo, hi): the lowest height with at least 45 % as much floor area (over 30 cm) as the
/// largest, so a wide roof over a floor does not win over the floor.
pub fn base(level: &Level, lo: Option<f32>, hi: Option<f32>) -> f32 {
    let (z0, h) = histogram(level);
    if std::env::var("R6SIGHT_HIST").is_ok() {
        let tot: f32 = h.iter().sum();
        for (i, a) in h.iter().enumerate() { if *a > tot * 0.01 { eprintln!("  z {:6.2}: {:5.1} %", z0 + i as f32 * 0.1, a / tot * 100.0); } }
    }
    let zs: Vec<(f32, f32)> = (0..h.len()).map(|i| {
        let a: f32 = (i.saturating_sub(1)..(i + 2).min(h.len())).map(|j| h[j]).sum();
        (z0 + i as f32 * 0.1 + 0.05, a)
    }).filter(|(z, _)| !lo.is_some_and(|l| *z < l) && !hi.is_some_and(|x| *z >= x)).collect();
    let max = zs.iter().map(|x| x.1).fold(0.0, f32::max);
    if max <= 0.0 { return lo.unwrap_or(level.building.min.z); }
    // the lowest qualifying bin, then the best bin within 40 cm of it
    let first = zs.iter().find(|x| x.1 >= max * 0.45).unwrap().0;
    let pick = |f: f32| zs.iter().filter(|x| x.0 >= f && x.0 <= f + 0.4).max_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0;
    let z = pick(first);
    // a landing or a lower wing under the floor: when a height up to 1.5 m over it holds far more floor in the band
    // the plan draws (a metre under to 60 cm over), that is the floor
    let band = |z: f32| -> f32 { (0..h.len()).filter(|&i| { let y = z0 + i as f32 * 0.1 + 0.05; y >= z - 1.0 && y <= z + 0.6 }).map(|i| h[i]).sum() };
    let up = zs.iter().filter(|x| x.0 > z + 0.3 && x.0 <= z + 1.5 && x.1 >= max * 0.45).map(|x| (x.0, band(x.0))).max_by(|a, b| a.1.total_cmp(&b.1));
    match up { Some((u, bu)) if bu >= 1.5 * band(z) => pick(u), _ => z }
}

/// Floors found from the level alone (for maps without a calibration): heights with at least 8 % of the floor
/// area, 2.6 m apart or more; a floor's range starts 1 m under it.
pub fn auto_storeys(level: &Level) -> Vec<Storey> {
    let (z0, h) = histogram(level);
    // smooth over 30 cm: a floor of several levels (steps, thresholds) is one peak
    let s: Vec<f32> = (0..h.len()).map(|i| (i.saturating_sub(1)..(i + 2).min(h.len())).map(|j| h[j]).sum()).collect();
    let total: f32 = h.iter().sum();
    let mut order: Vec<usize> = (0..s.len()).collect();
    order.sort_by(|a, b| s[*b].total_cmp(&s[*a]));
    let mut picked: Vec<f32> = Vec::new();
    for i in order {
        if s[i] < total * 0.05 { break; }
        let z = z0 + i as f32 * 0.1 + 0.05;
        if picked.iter().all(|p| (p - z).abs() >= 2.6) { picked.push(z); }
    }
    picked.sort_by(f32::total_cmp);
    let n = picked.len();
    picked.iter().enumerate().map(|(i, _)| Storey {
        name: format!("Floor {}", i + 1),
        lo: if i == 0 { None } else { Some(picked[i] - 1.0) },
        hi: if i + 1 == n { None } else { Some(picked[i + 1] - 1.0) },
    }).collect()
}

// ------------------------------------------------------------------ drawing

struct Grid { w: usize, h: usize, x0: f32, y0: f32, ppm: f32 }

impl Grid {
    fn px(&self, x: f32, y: f32) -> (f32, f32) { ((x - self.x0) * self.ppm, (self.y0 - y) * self.ppm) }
    fn idx(&self, i: i64, j: i64) -> Option<usize> {
        (i >= 0 && j >= 0 && (i as usize) < self.w && (j as usize) < self.h).then(|| j as usize * self.w + i as usize)
    }
    /// Calls `f(index, z)` for each pixel centre inside the triangle's footprint, with the triangle's height there.
    fn fill_tri(&self, t: &Tri, mut f: impl FnMut(usize, f32)) {
        let p: Vec<(f32, f32)> = t.iter().map(|v| self.px(v.x, v.y)).collect();
        let d = (p[1].0 - p[0].0) * (p[2].1 - p[0].1) - (p[2].0 - p[0].0) * (p[1].1 - p[0].1);
        if d.abs() < 1e-6 { return; }
        let (minx, maxx) = (p.iter().map(|q| q.0).fold(f32::MAX, f32::min), p.iter().map(|q| q.0).fold(f32::MIN, f32::max));
        let (miny, maxy) = (p.iter().map(|q| q.1).fold(f32::MAX, f32::min), p.iter().map(|q| q.1).fold(f32::MIN, f32::max));
        let (i0, i1) = ((minx - 0.5).ceil().max(0.0) as i64, ((maxx - 0.5).floor() as i64).min(self.w as i64 - 1));
        let (j0, j1) = ((miny - 0.5).ceil().max(0.0) as i64, ((maxy - 0.5).floor() as i64).min(self.h as i64 - 1));
        for j in j0..=j1 {
            for i in i0..=i1 {
                let (x, y) = (i as f32 + 0.5, j as f32 + 0.5);
                let a = ((p[1].0 - x) * (p[2].1 - y) - (p[2].0 - x) * (p[1].1 - y)) / d;
                let b = ((p[2].0 - x) * (p[0].1 - y) - (p[0].0 - x) * (p[2].1 - y)) / d;
                let c = 1.0 - a - b;
                if a < -1e-4 || b < -1e-4 || c < -1e-4 { continue; }
                f(j as usize * self.w + i as usize, a * t[0].z + b * t[1].z + c * t[2].z);
            }
        }
    }
    /// Marks a thick line between two world points.
    fn line(&self, m: &mut [bool], a: (f32, f32), b: (f32, f32), r: f32) {
        let (pa, pb) = (self.px(a.0, a.1), self.px(b.0, b.1));
        let n = ((pb.0 - pa.0).hypot(pb.1 - pa.1).ceil() as usize).max(1);
        let ri = r.ceil() as i64;
        for k in 0..=n {
            let t = k as f32 / n as f32;
            let (x, y) = (pa.0 + (pb.0 - pa.0) * t, pa.1 + (pb.1 - pa.1) * t);
            for dj in -ri..=ri {
                for di in -ri..=ri {
                    if ((di * di + dj * dj) as f32) > r * r + 0.5 { continue; }
                    if let Some(ix) = self.idx(x as i64 + di, y as i64 + dj) { m[ix] = true; }
                }
            }
        }
    }
    /// Marks the footprint of a box.
    fn rect(&self, m: &mut [bool], bb: &Aabb, grow: f32) {
        let (a, b) = (self.px(bb.min.x - grow, bb.max.y + grow), self.px(bb.max.x + grow, bb.min.y - grow));
        for j in a.1.floor() as i64..=b.1.ceil() as i64 {
            for i in a.0.floor() as i64..=b.0.ceil() as i64 {
                if let Some(ix) = self.idx(i, j) { m[ix] = true; }
            }
        }
    }
    /// The outline of a box's footprint.
    fn outline(&self, m: &mut [bool], bb: &Aabb, r: f32) {
        let (x0, y0, x1, y1) = (bb.min.x, bb.min.y, bb.max.x, bb.max.y);
        for (a, b) in [((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))] { self.line(m, a, b, r); }
    }
}

/// The segment where a triangle crosses the plane z = c, if it does.
pub fn cut(t: &Tri, c: f32) -> Option<((f32, f32), (f32, f32))> {
    let mut pts = Vec::with_capacity(2);
    for k in 0..3 {
        let (a, b) = (t[k], t[(k + 1) % 3]);
        if (a.z - c) * (b.z - c) < 0.0 {
            let s = (c - a.z) / (b.z - a.z);
            pts.push((a.x + (b.x - a.x) * s, a.y + (b.y - a.y) * s));
        }
    }
    (pts.len() == 2).then(|| (pts[0], pts[1]))
}

/// Grows then shrinks a mask by r pixels: closes the gap between a wall's two faces, so walls draw solid.
fn close(m: &[bool], w: usize, h: usize, r: usize) -> Vec<bool> {
    let pass = |src: &[bool], want: bool| -> Vec<bool> {
        // separable square structuring element: rows, then columns
        let mut tmp = vec![!want; w * h];
        for j in 0..h {
            for i in 0..w {
                let (a, b) = (i.saturating_sub(r), (i + r).min(w - 1));
                if (a..=b).any(|k| src[j * w + k] == want) { tmp[j * w + i] = want; }
            }
        }
        let mut out = vec![!want; w * h];
        for j in 0..h {
            for i in 0..w {
                let (a, b) = (j.saturating_sub(r), (j + r).min(h - 1));
                if (a..=b).any(|k| tmp[k * w + i] == want) { out[j * w + i] = want; }
            }
        }
        out
    };
    let grown = pass(m, true);
    pass(&grown, false)
}

#[derive(Clone, Copy)]
struct Rgb(u8, u8, u8);
fn mix(a: Rgb, b: Rgb, t: f32) -> Rgb {
    let t = t.clamp(0.0, 1.0);
    let l = |x: u8, y: u8| (x as f32 + (y as f32 - x as f32) * t).round() as u8;
    Rgb(l(a.0, b.0), l(a.1, b.1), l(a.2, b.2))
}

// the r6replay palette (drafting film, dark): graphite paper, chalk walls, the attack orange for what breaks
const BG: Rgb = Rgb(0x13, 0x17, 0x16);
const OUTSIDE: Rgb = Rgb(0x1f, 0x26, 0x24);
const INSIDE: Rgb = Rgb(0x33, 0x3d, 0x3a);
const LOW: Rgb = Rgb(0x0e, 0x11, 0x10);
const HIGH: Rgb = Rgb(0x5a, 0x66, 0x62);
const WALL: Rgb = Rgb(0xe3, 0xe8, 0xe1);
const OUTWALL: Rgb = Rgb(0x6b, 0x76, 0x71);
const SOFT: Rgb = Rgb(0xf0, 0x84, 0x3f);
const HATCH: Rgb = Rgb(0xe0, 0xb4, 0x5a);
const GLASS: Rgb = Rgb(0x6f, 0x97, 0xff);
const FURNITURE: Rgb = Rgb(0x4d, 0x58, 0x55);
const RAIL: Rgb = Rgb(0x9a, 0xa5, 0x9f);

fn named(level: &Level, tag: u32, pre: &str) -> bool { level.names.get(tag as usize).is_some_and(|n| n.starts_with(pre)) }

/// Whether there is a room under a spot of a floor at height `b`: down through the slab to a floor (an upward face,
/// not the plane under the world) with standing room over it. A lamp or a beam may hang under a hatch, so any of a
/// few spots around it will do.
fn room_below(level: &Level, x: f32, y: f32, b: f32) -> bool {
    let drop = |px: f32, py: f32| -> f32 {
        let mut z = b - 0.6;
        for _ in 0..12 {
            let Some((t, i)) = level.solid.first_hit_at(crate::geom::v3(px, py, z), crate::geom::v3(px, py, b - 7.0)) else { return -1.0 };
            let zh = z + t * (b - 7.0 - z);
            let tr = level.solid.tri(i);
            let ext = |g: fn(&crate::geom::V3) -> f32| tr.iter().map(g).fold(f32::MIN, f32::max) - tr.iter().map(g).fold(f32::MAX, f32::min);
            if ext(|v| v.x) > 40.0 && ext(|v| v.y) > 40.0 { return -1.0; }
            let up = tr[1].sub(tr[0]).cross(tr[2].sub(tr[0])).norm().z > 0.5;
            if up && zh <= b - 2.0 && level.solid.first_hit(crate::geom::v3(px, py, zh + 0.1), crate::geom::v3(px, py, zh + 1.9)).is_none() { return b - zh; }
            z = zh - 0.02;
        }
        -1.0
    };
    [(0.0, 0.0), (0.3, 0.3), (-0.3, 0.3), (0.3, -0.3), (-0.3, -0.3)].iter().any(|&(dx, dy)| drop(x + dx, y + dy) >= 1.4)
}

/// A reinforceable hatch: one size, 2.18 m square. Smaller breakable floor panels and the boxes outdoors are not
/// hatches. (A room-below or roof test drops real ones: a hatch under the sky, a floor drawn at the wrong height.)
fn real_hatch(bb: &Aabb) -> bool {
    (bb.max.x - bb.min.x - 2.18).abs() < 0.2 && (bb.max.y - bb.min.y - 2.18).abs() < 0.2
}

/// A triangle's smallest height: twice its area over its longest side (a wire's faces are a few centimetres).
fn sliver(t: &Tri) -> f32 {
    let (e0, e1, e2) = (t[1].sub(t[0]), t[2].sub(t[1]), t[0].sub(t[2]));
    let long = e0.len().max(e1.len()).max(e2.len()).max(1e-6);
    e0.cross(t[2].sub(t[0])).len() / long
}

/// How far a face leans from upright: its normal's height (0 for a wall, 1 for a floor).
fn lean(t: &Tri) -> f32 {
    let n = t[1].sub(t[0]).cross(t[2].sub(t[0]));
    (n.z / n.len().max(1e-9)).abs()
}

/// Draws one floor.
pub fn draw(level: &Level, s: &Storey) -> Plan { draw_at(level, s, base(level, s.lo, s.hi)).0 }

/// A floor on two levels (Skyscraper's upstairs): drawn at each height, each part from its own drawing.
fn draw_split(level: &Level, s: &Storey, alt: f32) -> Plan {
    let b = base(level, s.lo, s.hi);
    let (mut p, fa) = draw_at(level, s, b);
    let (q, fb) = draw_at(level, s, alt);
    let (w, h) = (p.width, p.height);
    let on = |f: &[f32], z: f32, ix: usize| f[ix] > z - 0.3 && f[ix] < z + 0.6;
    let upper: Vec<bool> = (0..w * h).map(|ix| on(&fb, alt, ix)).collect();
    // and a metre round it (its walls), where the lower part has no floor of its own
    let r = PPM as usize;
    for j in 0..h {
        for i in 0..w {
            let ix = j * w + i;
            if on(&fa, b, ix) && !upper[ix] { continue; }
            let near = (j.saturating_sub(r)..(j + r + 1).min(h)).any(|jj| (i.saturating_sub(r)..(i + r + 1).min(w)).any(|ii| upper[jj * w + ii]));
            if near { p.rgba[ix * 4..ix * 4 + 4].copy_from_slice(&q.rgba[ix * 4..ix * 4 + 4]); }
        }
    }
    p
}

fn draw_at(level: &Level, s: &Storey, b: f32) -> (Plan, Vec<f32>) {
    // wide enough for the 8 m frame and what the map's bounds add to it
    let grow = bounds(&level.map).map_or(0.0, |b| b.grow.into_iter().fold(0.0, f32::max));
    let area = level.building.expand(MARGIN.max(9.0 + grow));
    let g = Grid { w: ((area.max.x - area.min.x) * PPM).ceil() as usize, h: ((area.max.y - area.min.y) * PPM).ceil() as usize, x0: area.min.x, y0: area.max.y, ppm: PPM };
    let n = g.w * g.h;
    let (cut_z, low_z) = (b + CUT, b + CUT_LOW);

    // under the cut: the first surface looking down; over it: whether there is a roof within 8 m
    let mut floor = vec![f32::NEG_INFINITY; n];
    for t in &level.floors {
        if t.iter().all(|v| v.z > cut_z) || t.iter().all(|v| v.z < b - 12.0) { continue; }
        g.fill_tri(t, |ix, z| if z <= cut_z && z > floor[ix] { floor[ix] = z; });
    }
    let mut roof = vec![false; n];
    let mut wall = vec![false; n];
    let mut furn = vec![false; n];
    let mut rail = vec![false; n];
    let tris = level.solid.tris();
    for (k, t) in tris.iter().enumerate() {
        let tag = level.solid.tags[k];
        let (lo, hi) = (t.iter().map(|v| v.z).fold(f32::MAX, f32::min), t.iter().map(|v| v.z).fold(f32::MIN, f32::max));
        if hi > cut_z + 0.4 && lo < cut_z + 8.0 { g.fill_tri(t, |ix, z| if z > cut_z + 0.4 && z < cut_z + 8.0 { roof[ix] = true; }); }
        if named(level, tag, "breakable:object") {
            if let Some((a, c)) = cut(t, low_z) { g.line(&mut furn, a, c, 1.0); }
        } else if let Some((a, c)) = cut(t, cut_z) {
            // walls are upright: not a wire or a cable (a thin sliver the cut runs along), nor a face leaning far
            // over (invisible slopes through rooms), when the cut runs along it for a metre or more
            let long = (a.0 - c.0).hypot(a.1 - c.1) > 0.8;
            let tall = hi - lo > 14.0;
            if !(long && (sliver(t) < 0.15 || lean(t) > 0.3 || tall)) { g.line(&mut wall, a, c, 0.8); }
        }
    }
    // floorboards that are not floor faces (Oregon's upstairs is planks over joists): flat faces under a roof
    // near the floor's height
    for t in tris.iter() {
        if lean(t) > 0.9 && t.iter().all(|v| (v.z - b).abs() < 0.5) {
            g.fill_tri(t, |ix, z| if roof[ix] && z <= cut_z && z > floor[ix] { floor[ix] = z; });
        }
    }
    // gaps between floorboards (up to 40 cm, the same height on both sides) are floor, not the room below
    for (step, len, count) in [(1usize, g.w, g.h), (g.w, g.h, g.w)] {
        for line in 0..count {
            let at = |k: usize| if step == 1 { line * g.w + k } else { k * g.w + line };
            let mut k = 1;
            while k < len {
                let (a, z) = (at(k - 1), floor[at(k)]);
                let za = floor[a];
                if za.is_finite() && (!z.is_finite() || z < za - 0.3) {
                    let mut e = k;
                    while e < len && e - k < 9 && { let y = floor[at(e)]; !y.is_finite() || y < za - 0.3 } { e += 1; }
                    if e < len && e - k < 9 && (floor[at(e)] - za).abs() < 0.1 { for m in k..e { floor[at(m)] = za; } }
                    k = e.max(k + 1);
                } else { k += 1; }
            }
        }
    }
    // railings and soft-wall studs are not in the solid set: read their nodes' bounds through the breakables
    let mut soft = vec![false; n];
    let mut hatch = vec![false; n];
    let mut glass = vec![false; n];
    let mut breakfloor = vec![false; n];
    for (shape, bb) in &level.shapes {
        let spans = |z: f32| bb.min.z <= z && bb.max.z >= z;
        match shape.as_str() {
            "wall" if spans(cut_z) => g.rect(&mut soft, bb, 0.04),
            "window" if spans(cut_z) => g.rect(&mut glass, bb, 0.03),
            "railing" if spans(low_z) => g.rect(&mut rail, bb, 0.0),
            "hatch" if (bb.max.z - b).abs() < 0.5 && real_hatch(bb) => g.outline(&mut hatch, bb, 1.2),
            "floor" if (bb.max.z - b).abs() < 0.5 => g.rect(&mut breakfloor, bb, 0.0),
            _ => {}
        }
    }
    let wall = close(&wall, g.w, g.h, 4);
    let near = level.building.expand(1.5);
    let in_building = |ix: usize| {
        let (i, j) = ((ix % g.w) as f32 + 0.5, (ix / g.w) as f32 + 0.5);
        let (x, y) = (g.x0 + i / PPM, g.y0 - j / PPM);
        x >= near.min.x && x <= near.max.x && y >= near.min.y && y <= near.max.y
    };

    // step lines: risers (a rise of 8 to 45 cm between neighbours: stairs, thresholds) and, on slopes, each 25 cm
    // of height; not where it drops by more than a step (a wall's foot, a ledge). Heights are first smoothed over
    // half a metre within 10 cm, so floorboards and rugs never cross a line.
    let mut smooth = floor.clone();
    for j in 0..g.h {
        for i in 0..g.w {
            let z = floor[j * g.w + i];
            if !z.is_finite() { continue; }
            let (mut sum, mut cnt) = (0.0, 0.0);
            for jj in j.saturating_sub(5)..(j + 6).min(g.h) {
                for ii in i.saturating_sub(5)..(i + 6).min(g.w) {
                    let y = floor[jj * g.w + ii];
                    if y.is_finite() && (y - z).abs() < 0.1 { sum += y; cnt += 1.0; }
                }
            }
            smooth[j * g.w + i] = sum / cnt;
        }
    }
    let step = |z: f32| ((z - b) / 0.25 + 0.5).floor() as i32;
    let mut steps = vec![false; n];
    for j in 0..g.h.saturating_sub(1) {
        for i in 0..g.w - 1 {
            let ix = j * g.w + i;
            let z = floor[ix];
            if !z.is_finite() || !roof[ix] || z < b - 5.0 { continue; }
            for nb in [ix + 1, ix + g.w] {
                let y = floor[nb];
                if !y.is_finite() || (y - z).abs() >= 0.45 { continue; }
                if (y - z).abs() >= 0.08 || step(smooth[nb]) != step(smooth[ix]) { steps[ix] = true; }
            }
        }
    }
    // the frame: the soft walls and hatches (the site building; other buildings have roofs too, but no breakables)
    let site = site(level);
    let indoor = (site.min.x <= site.max.x).then(|| {
        let (a, c) = g.px(site.min.x, site.max.y);
        let (d, e) = g.px(site.max.x, site.min.y);
        (a.max(0.0) as usize, c.max(0.0) as usize, (d as usize).min(g.w - 1), (e as usize).min(g.h - 1))
    });
    let mut rgba = vec![0u8; n * 4];
    for ix in 0..n {
        let c = if wall[ix] && !soft[ix] { if in_building(ix) { WALL } else { OUTWALL } }
            else if soft[ix] { SOFT }
            else if glass[ix] { GLASS }
            else if hatch[ix] { HATCH }
            else if rail[ix] { RAIL }
            else if furn[ix] { FURNITURE }
            else if floor[ix].is_finite() {
                let base_c = if roof[ix] { INSIDE } else { OUTSIDE };
                let dz = floor[ix] - b;
                let c = if dz < -0.35 { mix(base_c, LOW, (-dz - 0.35) / 4.0 + 0.35) } else if dz > 0.3 { mix(base_c, HIGH, dz / CUT) } else { base_c };
                let c = if steps[ix] { mix(c, LOW, 0.6) } else { c };
                if breakfloor[ix] { mix(c, HATCH, 0.18) } else { c }
            } else { BG };
        rgba[ix * 4..ix * 4 + 4].copy_from_slice(&[c.0, c.1, c.2, 255]);
    }
    (Plan { name: s.name.clone(), lo: s.lo, hi: s.hi, base: b, width: g.w, height: g.h, x0: g.x0, y0: g.y0, rgba, indoor }, floor)
}

// ------------------------------------------------------------------ the simple plan
//
// A second drawing, flatter and stricter: what a player needs to read a floor at a glance. Walls come only from
// near-vertical faces tall enough to be walls (no contour lines of hillsides and rocks), floors are flat fields
// (indoor, outdoor near the floor's height, or lower: stairwells and drops), and nothing is drawn far from the
// building. Each pixel holds a class, so the same grid feeds the image, the editor and its edits.

/// Pixels per metre of the simple plan.
pub const SPPM: f32 = 16.0;
/// How far round the site building the simple plan reaches, and outdoor floor is kept.
const S_MARGIN: f32 = 18.0;

pub const C_NONE: u8 = 0;
pub const C_IN: u8 = 1;
pub const C_OUT: u8 = 2;
pub const C_LOW: u8 = 3;
pub const C_WALL: u8 = 4;
pub const C_SOFT: u8 = 5;
pub const C_GLASS: u8 = 6;
pub const C_HATCH: u8 = 7;
pub const C_RAIL: u8 = 8;
pub const C_FURN: u8 = 9;
pub const C_STEP: u8 = 10;
pub const C_OUTWALL: u8 = 11;

#[derive(Clone)]
pub struct Simple {
    pub name: String,
    pub lo: Option<f32>,
    pub hi: Option<f32>,
    pub base: f32,
    pub width: usize,
    pub height: usize,
    pub x0: f32,
    pub y0: f32,
    /// one class per pixel (C_*)
    pub cls: Vec<u8>,
}

impl Simple {
    pub fn transform(&self) -> ([[f32; 2]; 2], [f32; 2]) { ([[SPPM, 0.0], [0.0, -SPPM]], [-self.x0 * SPPM, self.y0 * SPPM]) }
    fn png(&self, color: png::ColorType, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, self.width as u32, self.height as u32);
            enc.set_color(color);
            enc.set_depth(png::BitDepth::Eight);
            enc.set_compression(png::Compression::Best);
            let mut w = enc.write_header().expect("png header");
            w.write_image_data(data).expect("png data");
        }
        out
    }
    /// The classes as a greyscale PNG (value = class).
    pub fn class_png(&self) -> Vec<u8> { self.png(png::ColorType::Grayscale, &self.cls) }
    /// The drawing.
    pub fn image_png(&self) -> Vec<u8> {
        let mut rgba = vec![0u8; self.cls.len() * 4];
        for (k, c) in self.cls.iter().enumerate() { rgba[k * 4..k * 4 + 4].copy_from_slice(&simple_color(*c)); }
        self.png(png::ColorType::Rgba, &rgba)
    }
    pub fn entry(&self, file: &str, classes: &str) -> serde_json::Value {
        let (m, o) = self.transform();
        serde_json::json!({ "name": self.name, "file": file, "classes": classes, "z": [self.lo, self.hi], "base": (self.base * 100.0).round() / 100.0,
            "matrix": m, "offset": o, "width": self.width, "height": self.height })
    }
    /// One class's pixels as rectangles `[x, y, w, h]`: runs along a row, joined down the rows when they line up.
    fn rects_of(&self, c: u8) -> Vec<[usize; 4]> {
        let (w, h) = (self.width, self.height);
        let mut out: Vec<[usize; 4]> = Vec::new();
        let mut open: std::collections::HashMap<(usize, usize), usize> = std::collections::HashMap::new();
        for j in 0..h {
            let mut next = std::collections::HashMap::new();
            let mut i = 0;
            while i < w {
                if self.cls[j * w + i] != c { i += 1; continue; }
                let s0 = i;
                while i < w && self.cls[j * w + i] == c { i += 1; }
                match open.get(&(s0, i)) {
                    Some(&r) => { out[r][3] += 1; next.insert((s0, i), r); }
                    None => { out.push([s0, j, i - s0, 1]); next.insert((s0, i), out.len() - 1); }
                }
            }
            open = next;
        }
        out
    }
    /// The plan as shapes in its pixel grid, for drawing crisp at any zoom: each class's pixels as rectangles
    /// `[x, y, w, h]` (runs along a row, joined down the rows when they line up), and each hatch as its box.
    pub fn vector(&self) -> serde_json::Value {
        let (w, h) = (self.width, self.height);
        let rects = |c: u8| self.rects_of(c);
        let hm: Vec<bool> = self.cls.iter().map(|&c| c == C_HATCH).collect();
        let hatches: Vec<[usize; 4]> = pieces8(&hm, w, h).iter().map(|p| {
            let (i0, i1, j0, j1) = bbox(p, w);
            [i0, j0, i1 - i0 + 1, j1 - j0 + 1]
        }).collect();
        // walls and windows as centre lines (drawn at one width, as a floor plan draws them), their ends taken to the
        // centre line of the wall they meet; what is not a straight run (pillars, diagonals, curves) stays as pixels
        let lines = |c: u8| -> (Vec<[f32; 4]>, Vec<[usize; 4]>, Vec<[usize; 4]>) {
            let m: Vec<bool> = self.cls.iter().map(|&x| x == c).collect();
            let (segs, rest) = bands(&m, w, h, 6);
            let mut l: Vec<(bool, f32, f32, f32, f32)> = segs.iter().map(|&(hz, s0, s1, c0, c1)| (hz, s0 as f32, (s1 + 1) as f32, (c0 + c1 + 1) as f32 / 2.0, (c1 + 1 - c0) as f32)).collect();
            let orig = l.clone();
            for x in l.iter_mut() {
                let (hz, a0, a1, mid, _) = *x;
                for &(oh, b0, b1, om, ot) in &orig {
                    if oh == hz || mid < b0 - 2.0 || mid > b1 + 2.0 { continue; }
                    if (a0 - om).abs() <= ot / 2.0 + 2.0 { x.1 = om; }
                    if (a1 - om).abs() <= ot / 2.0 + 2.0 { x.2 = om; }
                }
            }
            let out = l.iter().map(|&(hz, a0, a1, mid, _)| if hz { [a0, mid, a1, mid] } else { [mid, a0, mid, a1] }).collect();
            // the rest: a thin piece is part of a wall (a diagonal, a curve, a corner); a thick one (a wardrobe, a
            // shelf, a pillar: as tall as a wall, but a block) is drawn as an object
            let mut part = Simple { cls: vec![C_NONE; self.cls.len()], name: String::new(), ..self.clone() };
            let mut free = part.clone();
            for p in pieces8(&rest, w, h) {
                let (i0, i1, j0, j1) = bbox(&p, w);
                // thickness: the piece's area over its longest side (a diagonal's bounding box is wide both ways)
                let thick = p.len() as f32 / ((i1 - i0).max(j1 - j0) + 1) as f32;
                let thin = thick <= 0.4 * SPPM;
                for k in p { if thin { part.cls[k] = c; } else { free.cls[k] = c; } }
            }
            (out, part.rects_of(c), free.rects_of(c))
        };
        let (wl, wr, wf) = lines(C_WALL);
        let (gl, gr, gf) = lines(C_GLASS);
        let mut low = self.rects_of(C_RAIL);
        low.extend(wf);
        let mut gr = gr;
        gr.extend(gf);
        serde_json::json!({ "wallLines": wl, "wall": wr, "low": low, "windowLines": gl, "window": gr, "soft": rects(C_SOFT),
            "step": rects(C_STEP), "hatch": hatches })
    }
    fn at(&self, x: f32, y: f32) -> Option<usize> {
        let (i, j) = (((x - self.x0) * SPPM).floor(), ((self.y0 - y) * SPPM).floor());
        (i >= 0.0 && j >= 0.0 && (i as usize) < self.width && (j as usize) < self.height).then(|| j as usize * self.width + i as usize)
    }
    /// Applies the editor's operations (world coordinates): `{"t":"fill","x","y","to"}` clears the connected piece of
    /// one class under the point; `{"t":"erase","pts":[[x,y]...],"to","only"?:[classes]}` clears inside a polygon.
    pub fn apply(&mut self, ops: &[serde_json::Value]) {
        for op in ops {
            let to = op["to"].as_u64().unwrap_or(C_NONE as u64) as u8;
            match op["t"].as_str() {
                Some("fill") => {
                    let (x, y) = (op["x"].as_f64().unwrap_or(0.0) as f32, op["y"].as_f64().unwrap_or(0.0) as f32);
                    let Some(s) = self.at(x, y) else { continue };
                    let c = self.cls[s];
                    if c == to { continue; }
                    let mut stack = vec![s];
                    self.cls[s] = to;
                    while let Some(k) = stack.pop() {
                        let (i, j) = (k % self.width, k / self.width);
                        let mut push = |n: usize, cls: &mut Vec<u8>| if cls[n] == c { cls[n] = to; stack.push(n); };
                        if i > 0 { push(k - 1, &mut self.cls); }
                        if i + 1 < self.width { push(k + 1, &mut self.cls); }
                        if j > 0 { push(k - self.width, &mut self.cls); }
                        if j + 1 < self.height { push(k + self.width, &mut self.cls); }
                    }
                }
                Some("erase") => {
                    let pts: Vec<(f32, f32)> = op["pts"].as_array().map(|a| a.iter().map(|p| ((p[0].as_f64().unwrap_or(0.0) - self.x0 as f64) as f32 * SPPM, (self.y0 as f64 - p[1].as_f64().unwrap_or(0.0)) as f32 * SPPM)).collect()).unwrap_or_default();
                    if pts.len() < 3 { continue; }
                    let only: Option<Vec<u8>> = op["only"].as_array().map(|a| a.iter().filter_map(|v| v.as_u64().map(|x| x as u8)).collect());
                    let (y0, y1) = (pts.iter().map(|p| p.1).fold(f32::MAX, f32::min).max(0.0) as usize, (pts.iter().map(|p| p.1).fold(f32::MIN, f32::max) as usize).min(self.height - 1));
                    for j in y0..=y1 {
                        let yc = j as f32 + 0.5;
                        let mut xs: Vec<f32> = Vec::new();
                        for k in 0..pts.len() {
                            let (a, b) = (pts[k], pts[(k + 1) % pts.len()]);
                            if (a.1 <= yc) != (b.1 <= yc) { xs.push(a.0 + (yc - a.1) / (b.1 - a.1) * (b.0 - a.0)); }
                        }
                        xs.sort_by(f32::total_cmp);
                        for p in xs.chunks_exact(2) {
                            let (i0, i1) = ((p[0] - 0.5).ceil().max(0.0) as usize, ((p[1] - 0.5).floor().max(-1.0) as i64).min(self.width as i64 - 1));
                            for i in i0 as i64..=i1 {
                                let k = j * self.width + i as usize;
                                if only.as_ref().map_or(true, |o| o.contains(&self.cls[k])) { self.cls[k] = to; }
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    }
}

/// The simple plan's colours: flat fields, chalk walls, the attack orange for what breaks.
pub fn simple_color(c: u8) -> [u8; 4] {
    match c {
        C_IN => [0x3a, 0x45, 0x52, 255],
        C_OUT => [0x24, 0x2c, 0x34, 255],
        C_LOW => [0x1b, 0x21, 0x28, 255],
        C_WALL => [0xee, 0xf1, 0xec, 255],
        C_OUTWALL => [0x9a, 0xa4, 0xa8, 255],
        C_SOFT => [0xf0, 0x84, 0x3f, 255],
        C_GLASS => [0x7f, 0xb2, 0xff, 255],
        C_HATCH => [0xf2, 0xc2, 0x4e, 255],
        C_RAIL => [0x7e, 0xd3, 0xb8, 255],
        C_FURN => [0x52, 0x5e, 0x6b, 255],
        C_STEP => [0x80, 0x8c, 0x98, 255],
        _ => [0x14, 0x18, 0x1d, 255],
    }
}

/// Every floor of a level, simply, in one frame (the site building and S_MARGIN round it).
pub fn draw_simple_all(level: &Level, storeys: Option<Vec<Storey>>) -> Vec<Simple> {
    let storeys = storeys.filter(|s| !s.is_empty()).unwrap_or_else(|| auto_storeys(level));
    storeys.iter().map(|s| draw_simple(level, s)).collect()
}

pub fn draw_simple(level: &Level, s: &Storey) -> Simple {
    let b = base(level, s.lo, s.hi);
    let site = site(level);
    let area = site.expand(S_MARGIN);
    let g = Grid { w: ((area.max.x - area.min.x) * SPPM).ceil() as usize, h: ((area.max.y - area.min.y) * SPPM).ceil() as usize, x0: area.min.x, y0: area.max.y, ppm: SPPM };
    let n = g.w * g.h;
    let (cut_z, low_z) = (b + CUT, b + CUT_LOW);

    let mut floor = vec![f32::NEG_INFINITY; n];
    for t in &level.floors {
        if t.iter().all(|v| v.z > cut_z) || t.iter().all(|v| v.z < b - 8.0) { continue; }
        g.fill_tri(t, |ix, z| if z <= cut_z && z > floor[ix] { floor[ix] = z; });
    }
    let mut roof = vec![false; n];
    let mut wall = vec![false; n];
    let mut furn = vec![false; n];
    let tris = level.solid.tris();
    for (i, t) in tris.iter().enumerate() {
        let tag = level.solid.tags[i];
        let (lo, hi) = (t.iter().map(|v| v.z).fold(f32::MAX, f32::min), t.iter().map(|v| v.z).fold(f32::MIN, f32::max));
        if hi > cut_z + 0.4 && lo < cut_z + 8.0 { g.fill_tri(t, |ix, z| if z > cut_z + 0.4 && z < cut_z + 8.0 { roof[ix] = true; }); }
        if named(level, tag, "breakable:object") {
            if let Some((a, c)) = cut(t, low_z) { g.line(&mut furn, a, c, 1.0); }
            continue;
        }
        // a wall: a near-vertical face that reaches from near the floor to over the cut (a hillside is neither)
        let nrm = t[1].sub(t[0]).cross(t[2].sub(t[0]));
        let len = (nrm.x * nrm.x + nrm.y * nrm.y + nrm.z * nrm.z).sqrt();
        if len <= 0.0 || (nrm.z / len).abs() > 0.25 || lo > b + 0.6 { continue; }
        if let Some((a, c)) = cut(t, cut_z) { g.line(&mut wall, a, c, 0.8); }
    }
    let mut soft = vec![false; n];
    let mut hatch = vec![false; n];
    let mut glass = vec![false; n];
    let mut rail = vec![false; n];
    for (shape, bb) in &level.shapes {
        let spans = |z: f32| bb.min.z <= z && bb.max.z >= z;
        match shape.as_str() {
            "wall" if spans(cut_z) => g.rect(&mut soft, bb, 0.04),
            "window" if spans(cut_z) => g.rect(&mut glass, bb, 0.03),
            "railing" if spans(low_z) => g.rect(&mut rail, bb, 0.0),
            "hatch" if (bb.max.z - b).abs() < 0.5 && real_hatch(bb) => g.outline(&mut hatch, bb, 1.2),
            _ => {}
        }
    }
    let wall = close(&wall, g.w, g.h, 3);
    let near = site.expand(1.5);
    let world = |ix: usize| (g.x0 + ((ix % g.w) as f32 + 0.5) / SPPM, g.y0 - ((ix / g.w) as f32 + 0.5) / SPPM);
    let in_site = |ix: usize| { let (x, y) = world(ix); x >= near.min.x && x <= near.max.x && y >= near.min.y && y <= near.max.y };

    let step = |z: f32| ((z - b) / 0.25).floor() as i32;
    let mut steps = vec![false; n];
    for j in 0..g.h.saturating_sub(1) {
        for i in 0..g.w - 1 {
            let ix = j * g.w + i;
            let z = floor[ix];
            if !z.is_finite() || !roof[ix] || z < b - 5.0 || !in_site(ix) { continue; }
            for nb in [ix + 1, ix + g.w] {
                let y = floor[nb];
                if y.is_finite() && (y - z).abs() < 0.45 && step(y) != step(z) { steps[ix] = true; }
            }
        }
    }
    let mut cls = vec![C_NONE; n];
    for ix in 0..n {
        let z = floor[ix];
        let dz = z - b;
        // floor: indoor (roofed), outdoor only near the floor's height (no hills, no pits), lower for drops
        let fl = if !z.is_finite() { C_NONE }
            else if roof[ix] && in_site(ix) { if dz < -0.6 { C_LOW } else { C_IN } }
            else if dz.abs() <= 1.6 { C_OUT }
            else if dz < -1.6 && in_site(ix) { C_LOW }
            else { C_NONE };
        cls[ix] = if soft[ix] { C_SOFT }
            else if glass[ix] { C_GLASS }
            else if wall[ix] { if in_site(ix) { C_WALL } else if fl != C_NONE { C_OUTWALL } else { C_NONE } }
            else if hatch[ix] { C_HATCH }
            else if rail[ix] && fl != C_NONE { C_RAIL }
            else if furn[ix] && fl == C_IN { C_FURN }
            else if steps[ix] && fl == C_IN { C_STEP }
            else { fl };
    }
    // pinholes: a pixel with no floor between two of the same floor (seams between ground tiles)
    for _ in 0..2 {
        for j in 1..g.h - 1 {
            for i in 1..g.w - 1 {
                let k = j * g.w + i;
                if cls[k] != C_NONE { continue; }
                let (l, r, u, d) = (cls[k - 1], cls[k + 1], cls[k - g.w], cls[k + g.w]);
                if l == r && matches!(l, C_IN | C_OUT | C_LOW) { cls[k] = l; } else if u == d && matches!(u, C_IN | C_OUT | C_LOW) { cls[k] = u; }
            }
        }
    }
    // outdoor walls: keep fences and walls (a piece 2.5 m long or more), drop trunks, posts and rock edges
    let mut seen = vec![false; n];
    for s0 in 0..n {
        if cls[s0] != C_OUTWALL || seen[s0] { continue; }
        let (mut piece, mut stack) = (vec![s0], vec![s0]);
        seen[s0] = true;
        while let Some(k) = stack.pop() {
            let (i, j) = (k % g.w, k / g.w);
            for nb in [(i > 0).then(|| k - 1), (i + 1 < g.w).then(|| k + 1), (j > 0).then(|| k - g.w), (j + 1 < g.h).then(|| k + g.w)].into_iter().flatten() {
                if cls[nb] == C_OUTWALL && !seen[nb] { seen[nb] = true; piece.push(nb); stack.push(nb); }
            }
        }
        let (mut i0, mut i1, mut j0, mut j1) = (usize::MAX, 0, usize::MAX, 0);
        for &k in &piece { let (i, j) = (k % g.w, k / g.w); i0 = i0.min(i); i1 = i1.max(i); j0 = j0.min(j); j1 = j1.max(j); }
        let long = (i1 - i0).max(j1 - j0) as f32 / SPPM;
        // a long thin piece is a wall; a blob (rock, bush, trunk ring) fills much of its box
        let fill = piece.len() as f32 / (((i1 - i0 + 1) * (j1 - j0 + 1)) as f32);
        let short = (i1 - i0).min(j1 - j0) as f32 / SPPM;
        let keep = long >= 2.5 && fill <= 0.35 && (short <= 1.0 || long >= 10.0);
        if !keep { for k in piece { cls[k] = C_OUT; } }
    }
    Simple { name: s.name.clone(), lo: s.lo, hi: s.hi, base: b, width: g.w, height: g.h, x0: g.x0, y0: g.y0, cls }
}

// ------------------------------------------------------------------ the minimal plan
//
// Only what a player reads a floor by: the building's walls, its windows, soft walls and hatches. Walls are
// straightened: most of a building runs along two axes at right angles, so walls along them become clean bands of
// one thickness meeting at right angles; only walls off both axes (diagonals, curves) keep their drawn shape.

/// Heights over the floor the minimal plan reads the level at: low cover and window sills, counters and half walls,
/// through a window, over a standing head, and lintels over doors and windows.
const H_SILL: f32 = 0.6;
const H_LOW: f32 = 0.85;
const H_MID: f32 = 1.15;
const H_MID2: f32 = 1.45;
const H_HEAD: f32 = 1.75;
const H_TOP: f32 = 2.3;
/// How far past the site building a defender's area may reach (tunnels, porches), and how far round it walls count.
const M_REACH: f32 = 30.0;
const M_WALLS: f32 = 1.0;


/// The building's main axis in degrees [0, 90): the length-weighted mode of the wall directions.
fn main_axis(segs: &[((f32, f32), (f32, f32))]) -> f32 {
    let mut h = [0f32; 90];
    let mut all = Vec::new();
    for (a, b) in segs {
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let l = dx.hypot(dy);
        if l < 0.05 { continue; }
        let d = dy.atan2(dx).to_degrees().rem_euclid(90.0);
        h[(d as usize).min(89)] += l;
        all.push((d, l));
    }
    let sm = |i: i32| (-2..=2).map(|k| h[(i + k).rem_euclid(90) as usize]).sum::<f32>();
    let best = (0..90).max_by(|a, b| sm(*a).total_cmp(&sm(*b))).unwrap_or(0);
    // refine: the length-weighted mean of the walls' own angles within 3 degrees of the best bin (circular)
    let c = best as f32 + 0.5;
    let (mut s, mut w) = (0f32, 0f32);
    for (d, l) in all {
        let mut x = d - c;
        if x > 45.0 { x -= 90.0; }
        if x < -45.0 { x += 90.0; }
        if x.abs() <= 3.0 { s += x * l; w += l; }
    }
    let t = if w > 0.0 { (c + s / w).rem_euclid(90.0) } else { 0.0 };
    // the maps are built along the world's axes: a degree or two off is the walls' noise, and drawing a plan turned
    // by it would step every long wall by a pixel every few metres
    if t < 2.0 || t > 88.0 { 0.0 } else { t }
}

/// What is solid at one height: every face crossing it, with its outward normal ([ax, ay, cx, cy, nx, ny] in the
/// grid's frame). Along each row and each column, from a face turned away from the scan to the next face turned
/// towards it (up to `span` metres), is inside a solid; the faces themselves count too.
fn occupancy(segs: &[[f32; 6]], f: &Grid, span: f32) -> Vec<bool> {
    let (w, h) = (f.w, f.h);
    let mut m = vec![false; w * h];
    let sp = span * f.ppm;
    let mut rows: Vec<Vec<(f32, i8)>> = vec![Vec::new(); h];
    let mut cols: Vec<Vec<(f32, i8)>> = vec![Vec::new(); w];
    for s in segs {
        let (pa, pc) = (f.px(s[0], s[1]), f.px(s[2], s[3]));
        let (nx, npy) = (s[4], -s[5]); // pixel rows grow downward
        if nx.abs() > 0.15 && (pc.1 - pa.1).abs() > 1e-6 {
            let (lo, hi) = (pa.1.min(pc.1), pa.1.max(pc.1));
            for j in (lo - 0.5).ceil().max(0.0) as i64..=((hi - 0.5).floor() as i64).min(h as i64 - 1) {
                let t = (j as f32 + 0.5 - pa.1) / (pc.1 - pa.1);
                rows[j as usize].push((pa.0 + t * (pc.0 - pa.0), if nx < 0.0 { 1 } else { -1 }));
            }
        }
        if npy.abs() > 0.15 && (pc.0 - pa.0).abs() > 1e-6 {
            let (lo, hi) = (pa.0.min(pc.0), pa.0.max(pc.0));
            for i in (lo - 0.5).ceil().max(0.0) as i64..=((hi - 0.5).floor() as i64).min(w as i64 - 1) {
                let t = (i as f32 + 0.5 - pa.0) / (pc.0 - pa.0);
                cols[i as usize].push((pa.1 + t * (pc.1 - pa.1), if npy < 0.0 { 1 } else { -1 }));
            }
        }
        f.line(&mut m, (s[0], s[1]), (s[2], s[3]), 0.0);
    }
    let walk = |v: &mut Vec<(f32, i8)>, n: usize, mut put: Box<dyn FnMut(usize) + '_>| {
        v.sort_by(|a, b| a.0.total_cmp(&b.0));
        let (mut wn, mut prev) = (0i32, f32::MIN);
        for &(x, sg) in v.iter() {
            if x - prev > sp { wn = 0; }
            else if wn > 0 {
                for k in ((prev - 0.5).ceil().max(0.0) as i64)..=((x - 0.5).floor() as i64).min(n as i64 - 1) { put(k as usize); }
            }
            wn = (wn + sg as i32).max(0);
            prev = x;
        }
    };
    for (j, r) in rows.iter_mut().enumerate() { let mm = &mut m; walk(r, w, Box::new(move |i| mm[j * w + i] = true)); }
    for (i, c) in cols.iter_mut().enumerate() { let mm = &mut m; walk(c, h, Box::new(move |j| mm[j * w + i] = true)); }
    m
}

/// Grows a mask by r pixels (a square).
pub(crate) fn grow(m: &[bool], w: usize, h: usize, r: usize) -> Vec<bool> {
    let mut tmp = vec![false; w * h];
    for j in 0..h {
        let mut last: i64 = -(r as i64) - 1;
        for i in 0..w { if m[j * w + i] { last = i as i64; } if i as i64 - last <= r as i64 { tmp[j * w + i] = true; } }
        last = (w + r + 1) as i64;
        for i in (0..w).rev() { if m[j * w + i] { last = i as i64; } if last - i as i64 <= r as i64 { tmp[j * w + i] = true; } }
    }
    let mut out = vec![false; w * h];
    for i in 0..w {
        let mut last: i64 = -(r as i64) - 1;
        for j in 0..h { if tmp[j * w + i] { last = j as i64; } if j as i64 - last <= r as i64 { out[j * w + i] = true; } }
        last = (h + r + 1) as i64;
        for j in (0..h).rev() { if tmp[j * w + i] { last = j as i64; } if last - j as i64 <= r as i64 { out[j * w + i] = true; } }
    }
    out
}

/// The 4-connected pieces of a mask.
pub(crate) fn pieces(mask: &[bool], w: usize, h: usize) -> Vec<Vec<usize>> {
    let mut seen = vec![false; w * h];
    let mut out = Vec::new();
    for s0 in 0..w * h {
        if !mask[s0] || seen[s0] { continue; }
        let (mut piece, mut stack) = (vec![], vec![s0]);
        seen[s0] = true;
        while let Some(k) = stack.pop() {
            piece.push(k);
            let (i, j) = (k % w, k / w);
            for nb in [(i > 0).then(|| k - 1), (i + 1 < w).then(|| k + 1), (j > 0).then(|| k - w), (j + 1 < h).then(|| k + w)].into_iter().flatten() {
                if mask[nb] && !seen[nb] { seen[nb] = true; stack.push(nb); }
            }
        }
        out.push(piece);
    }
    out
}

/// The 8-connected pieces of a mask.
fn pieces8(mask: &[bool], w: usize, h: usize) -> Vec<Vec<usize>> {
    let mut seen = vec![false; w * h];
    let mut out = Vec::new();
    for s0 in 0..w * h {
        if !mask[s0] || seen[s0] { continue; }
        let (mut piece, mut stack) = (vec![], vec![s0]);
        seen[s0] = true;
        while let Some(k) = stack.pop() {
            piece.push(k);
            let (i, j) = ((k % w) as i64, (k / w) as i64);
            for dj in -1..=1i64 { for di in -1..=1i64 {
                let (x, y) = (i + di, j + dj);
                if x < 0 || y < 0 || x >= w as i64 || y >= h as i64 { continue; }
                let q = y as usize * w + x as usize;
                if mask[q] && !seen[q] { seen[q] = true; stack.push(q); }
            } }
        }
        out.push(piece);
    }
    out
}

/// Straightens a mask's bands along the grid's axes: each run of a band (pixels whose run along one axis is longer
/// than across it, and at least `min_run`) becomes a rectangle whose sides are the medians of its columns' sides,
/// so the ragged edges that per-pixel tests leave become straight lines. A band whose sides step (a thicker part,
/// an offset) is split there; bumps of a column or two are flattened. Diagonals and curves keep their pixels.
/// A mask's straight runs: bands along the axes (`horizontal, from, to, side, other side`, inclusive), each a
/// stretch of one thickness, and the pixels left over (pieces shorter than about twice their thickness: diagonals,
/// curves, pillars).
type Band = (bool, usize, usize, usize, usize);
fn bands(m: &[bool], w: usize, h: usize, min_run: u16) -> (Vec<Band>, Vec<bool>) {
    let n = w * h;
    let mut hr = vec![0u16; n];
    let mut vr = vec![0u16; n];
    for j in 0..h { let mut i = 0; while i < w { if !m[j * w + i] { i += 1; continue; } let s0 = i; while i < w && m[j * w + i] { i += 1; } for x in s0..i { hr[j * w + x] = (i - s0).min(65535) as u16; } } }
    for i in 0..w { let mut j = 0; while j < h { if !m[j * w + i] { j += 1; continue; } let s0 = j; while j < h && m[j * w + i] { j += 1; } for y in s0..j { vr[y * w + i] = (j - s0).min(65535) as u16; } } }
    let mut out = m.to_vec();
    let mut fill: Vec<(bool, usize, usize, usize, usize)> = Vec::new(); // (horizontal, a0, a1, c0, c1)
    for horiz in [true, false] {
        let sel: Vec<bool> = (0..n).map(|k| m[k] && if horiz { hr[k] >= vr[k] && hr[k] >= min_run } else { vr[k] > hr[k] && vr[k] >= min_run }).collect();
        for p in pieces(&sel, w, h) {
            let (i0, i1, j0, j1) = bbox(&p, w);
            let (a0, a1) = if horiz { (i0, i1) } else { (j0, j1) };
            let mut col: Vec<Option<(usize, usize)>> = vec![None; a1 - a0 + 1];
            for &k in &p {
                let (i, j) = (k % w, k / w);
                let (a, c) = if horiz { (i, j) } else { (j, i) };
                let e = &mut col[a - a0];
                *e = Some(match *e { None => (c, c), Some((t, b)) => (t.min(c), b.max(c)) });
            }
            let med = |v: &[(usize, usize, usize)]| {
                let v = &v[v.len().saturating_sub(16)..];
                let mut t: Vec<usize> = v.iter().map(|x| x.1).collect();
                let mut b: Vec<usize> = v.iter().map(|x| x.2).collect();
                t.sort_unstable(); b.sort_unstable();
                (t[t.len() / 2], b[b.len() / 2])
            };
            let mut segs: Vec<(usize, usize, usize, usize)> = Vec::new();
            let mut cur: Vec<(usize, usize, usize)> = Vec::new();
            let mut pend: Vec<(usize, usize, usize)> = Vec::new();
            let flush = |cur: &mut Vec<(usize, usize, usize)>, segs: &mut Vec<(usize, usize, usize, usize)>| {
                if cur.is_empty() { return; }
                let (t, b) = med(cur);
                // the medians of the whole run, not of its tail
                let mut tt: Vec<usize> = cur.iter().map(|x| x.1).collect();
                let mut bb: Vec<usize> = cur.iter().map(|x| x.2).collect();
                tt.sort_unstable(); bb.sort_unstable();
                let (t, b) = if cur.len() > 16 { (tt[tt.len() / 2], bb[bb.len() / 2]) } else { (t, b) };
                segs.push((cur[0].0, cur[cur.len() - 1].0, t, b.max(t)));
                cur.clear();
            };
            for a in a0..=a1 {
                match col[a - a0] {
                    None => { cur.append(&mut pend); flush(&mut cur, &mut segs); }
                    Some((t, b)) => {
                        if cur.is_empty() { cur.push((a, t, b)); continue; }
                        let (mt, mb) = med(&cur);
                        if t.abs_diff(mt) <= 2 && b.abs_diff(mb) <= 2 { cur.append(&mut pend); cur.push((a, t, b)); }
                        else {
                            pend.push((a, t, b));
                            if pend.len() >= 3 { flush(&mut cur, &mut segs); cur.append(&mut pend); }
                        }
                    }
                }
            }
            cur.append(&mut pend);
            flush(&mut cur, &mut segs);
            for (s0, s1, c0, c1) in segs {
                // a run only a little longer than thick is a step of a diagonal or a curve: it keeps its pixels
                if s1 - s0 + 1 < (2 * (c1 - c0 + 1)).max(10) { continue; }
                for &k in &p {
                    let (i, j) = (k % w, k / w);
                    let a = if horiz { i } else { j };
                    if a >= s0 && a <= s1 { out[k] = false; }
                }
                fill.push((horiz, s0, s1, c0, c1));
            }
        }
    }
    (fill, out)
}

fn straighten(m: &[bool], w: usize, h: usize, min_run: u16) -> Vec<bool> {
    let (fill, mut out) = bands(m, w, h, min_run);
    for (horiz, s0, s1, c0, c1) in fill {
        for a in s0..=s1 { for c in c0..=c1 { let k = if horiz { c * w + a } else { a * w + c }; out[k] = true; } }
    }
    out
}

/// Draws a straight line of pixels from (x0, y0) to (x1, y1).
fn put_line(m: &mut [bool], w: usize, h: usize, (x0, y0): (f32, f32), (x1, y1): (f32, f32)) {
    let steps = (x1 - x0).abs().max((y1 - y0).abs()).ceil().max(1.0) as usize;
    for s in 0..=steps {
        let t = s as f32 / steps as f32;
        let (x, y) = ((x0 + t * (x1 - x0)).round(), (y0 + t * (y1 - y0)).round());
        if x >= 0.0 && y >= 0.0 && (x as usize) < w && (y as usize) < h { m[y as usize * w + x as usize] = true; }
    }
}

fn bbox(piece: &[usize], w: usize) -> (usize, usize, usize, usize) {
    let (mut i0, mut i1, mut j0, mut j1) = (usize::MAX, 0, usize::MAX, 0);
    for &k in piece { let (i, j) = (k % w, k / w); i0 = i0.min(i); i1 = i1.max(i); j0 = j0.min(j); j1 = j1.max(j); }
    (i0, i1, j0, j1)
}

pub fn draw_minimal(level: &Level, s: &Storey) -> Simple {
    let b = base(level, s.lo, s.hi);
    if std::env::var("R6_BASEONLY").is_ok() {
        eprintln!("BASE {} {:.2}", s.name, b);
        return Simple { name: s.name.clone(), lo: s.lo, hi: s.hi, base: b, width: 1, height: 1, x0: 0.0, y0: 0.0, cls: vec![C_NONE] };
    }
    let site = site(level);
    let tris = level.solid.tris();

    // the building's axes, from its walls at the cut
    let mut segs = Vec::new();
    let near = site.expand(1.0);
    let inside = |p: (f32, f32)| p.0 >= near.min.x && p.0 <= near.max.x && p.1 >= near.min.y && p.1 <= near.max.y;
    for t in tris.iter() {
        let nrm = t[1].sub(t[0]).cross(t[2].sub(t[0]));
        let len = nrm.len();
        if len <= 0.0 || (nrm.z / len).abs() > 0.25 { continue; }
        if let Some((a, c)) = cut(t, b + H_MID) { if inside(a) && inside(c) { segs.push((a, c)); } }
    }
    let theta = main_axis(&segs).to_radians();
    if std::env::var("R6_THETA").is_ok() { eprintln!("{} theta {:.2}", s.name, theta.to_degrees()); }
    let (cx, cy) = ((site.min.x + site.max.x) / 2.0, (site.min.y + site.max.y) / 2.0);
    let (cs, sn) = (theta.cos(), theta.sin());
    let to_f = |x: f32, y: f32| { let (dx, dy) = (x - cx, y - cy); (dx * cs + dy * sn, -dx * sn + dy * cs) };
    let to_w = |u: f32, v: f32| (cx + u * cs - v * sn, cy + u * sn + v * cs);
    let rot = |t: &Tri| -> Tri { t.map(|p| { let (u, v) = to_f(p.x, p.y); crate::geom::v3(u, v, p.z) }) };

    // the frame: the site building and M_REACH round it, in the building's axes
    let reach = site.expand(M_REACH);
    let corners = [(reach.min.x, reach.min.y), (reach.max.x, reach.min.y), (reach.min.x, reach.max.y), (reach.max.x, reach.max.y)].map(|(x, y)| to_f(x, y));
    let (u0, u1) = (corners.iter().map(|p| p.0).fold(f32::MAX, f32::min), corners.iter().map(|p| p.0).fold(f32::MIN, f32::max));
    let (v0, v1) = (corners.iter().map(|p| p.1).fold(f32::MAX, f32::min), corners.iter().map(|p| p.1).fold(f32::MIN, f32::max));
    let f = Grid { w: ((u1 - u0) * SPPM).ceil() as usize, h: ((v1 - v0) * SPPM).ceil() as usize, x0: u0, y0: v1, ppm: SPPM };
    let (fw, fh) = (f.w, f.h);
    let n = fw * fh;
    let fworld = |k: usize| to_w(f.x0 + ((k % fw) as f32 + 0.5) / SPPM, f.y0 - ((k / fw) as f32 + 0.5) / SPPM);
    let in_box = |k: usize, bb: &Aabb| { let (x, y) = fworld(k); x >= bb.min.x && x <= bb.max.x && y >= bb.min.y && y <= bb.max.y };

    // walkable surfaces: the top one under the cut (floor), and the top one within a storey (stairs)
    let mut floor = vec![f32::NEG_INFINITY; n];
    let mut top = vec![f32::NEG_INFINITY; n];
    for t in &level.floors {
        if t.iter().all(|v| v.z > b + 2.9) || t.iter().all(|v| v.z < b - 6.0) { continue; }
        f.fill_tri(&rot(t), |ix, z| {
            if z <= b + CUT && z > floor[ix] { floor[ix] = z; }
        });
    }
    // a roof: the lowest solid surface over the cut
    let mut roof = vec![f32::INFINITY; n];
    let mut ceil = vec![f32::INFINITY; n];
    let ground_roof = std::env::var("R6_GROUND_ROOF").is_ok();
    for (i, t) in tris.iter().enumerate() {
        let (lo, hi) = (t.iter().map(|v| v.z).fold(f32::MAX, f32::min), t.iter().map(|v| v.z).fold(f32::MIN, f32::max));
        if hi <= b + 1.6 || lo >= b + 9.0 { continue; }
        let ground = !ground_roof && level.names.get(level.solid.tags[i] as usize).is_some_and(|n| n.contains("ground"));
        let down = t[1].sub(t[0]).cross(t[2].sub(t[0])).norm().z < -0.5;
        let _ = down;
        // ceil: whatever is overhead, the street over a sewer included (its top is the only face there)
        f.fill_tri(&rot(t), |ix, z| if z > b + 1.6 {
            if !ground && z < roof[ix] { roof[ix] = z; }
            if z < ceil[ix] { ceil[ix] = z; }
        });
    }
    // the top walkable surface within a storey: one with standing room under the ceiling over it (not the slab
    // over a garage, not the top of a wall)
    for t in &level.floors {
        if t.iter().all(|v| v.z > b + 2.9) || t.iter().all(|v| v.z < b - 6.0) { continue; }
        // one face tens of metres wide is the plane under the whole world, not a floor
        let ext = |g: fn(&crate::geom::V3) -> f32| t.iter().map(g).fold(f32::MIN, f32::max) - t.iter().map(g).fold(f32::MAX, f32::min);
        if ext(|v| v.x) > 40.0 && ext(|v| v.y) > 40.0 { continue; }
        f.fill_tri(&rot(t), |ix, z| if z <= b + 2.9 && z <= ceil[ix] - 1.5 && z > top[ix] { top[ix] = z; });
    }

    // what is solid at each height
    let at_span = |hz: f32, span: f32| -> Vec<bool> {
        let z = b + hz;
        let mut sg = Vec::new();
        for t in tris.iter() {
            if !t.iter().any(|v| v.z < z) || !t.iter().any(|v| v.z > z) { continue; }
            let nrm = t[1].sub(t[0]).cross(t[2].sub(t[0]));
            let hl = nrm.x.hypot(nrm.y);
            if hl < 1e-9 { continue; }
            let Some((a, c)) = cut(t, z) else { continue };
            let (fa, fc) = (to_f(a.0, a.1), to_f(c.0, c.1));
            let (nu, nv) = ((nrm.x * cs + nrm.y * sn) / hl, (-nrm.x * sn + nrm.y * cs) / hl);
            sg.push([fa.0, fa.1, fc.0, fc.1, nu, nv]);
        }
        occupancy(&sg, &f, span)
    };
    let at = |hz: f32| at_span(hz, 1.6);
    let (o_sill, o_low, o_mid, o_mid2, o_head, o_top) = (at(H_SILL), at(H_LOW), at(H_MID), at(H_MID2), at(H_HEAD), at(H_TOP));
    if let Ok(dir) = std::env::var("R6_DEBUG") {
        for (name, m) in [("sill", &o_sill), ("mid", &o_mid), ("mid2", &o_mid2), ("head", &o_head), ("top", &o_top)] {
            let d = Simple { name: String::new(), lo: None, hi: None, base: b, width: fw, height: fh, x0: 0.0, y0: 0.0, cls: m.iter().map(|&x| if x { C_WALL } else { C_NONE }).collect() };
            let _ = std::fs::write(format!("{dir}/{}-{name}.png", s.name), d.image_png());
        }
    }

    // where defenders go: roofed floor at this floor's height, spreading through open space (not through walls) from
    // the soft walls and hatches, which only the site building has; away from it only under a low roof (a tunnel,
    // not a tree)
    let site2 = site.expand(2.0);
    let area: Vec<bool> = (0..n).map(|k| {
        let z = floor[k];
        // standing room, at this floor's height (a lower roof outside is not a floor of the building)
        z.is_finite() && z >= b - 1.0 && z <= b + 0.6 && roof[k].is_finite() && roof[k] - z >= 1.9 && (in_box(k, &site2) || roof[k] - z <= 4.0)
    }).collect();
    // the area's bounds: the faces themselves (a tunnel's rock does not pair up into solids the way walls do)
    let (l_sill, l_mid, l_head) = (at_span(H_SILL, 0.0), at_span(H_MID, 0.0), at_span(H_HEAD, 0.0));
    let barrier = close(&(0..n).map(|k| l_sill[k] || l_mid[k] || l_head[k]).collect::<Vec<_>>(), fw, fh, 1);
    let area: Vec<bool> = (0..n).map(|k| area[k] && !barrier[k]).collect();
    let mut seed = vec![false; n];
    let mut seeded = false;
    for (shape, bb) in &level.shapes {
        let here = match shape.as_str() {
            "wall" => bb.min.z <= b + H_MID && bb.max.z >= b + H_MID,
            "hatch" => (bb.max.z - b).abs() < 0.6 || (bb.min.z - b - 3.0).abs() < 1.5,
            _ => false,
        };
        if !here { continue; }
        let pts = [(bb.min.x, bb.min.y), (bb.max.x, bb.max.y), (bb.min.x, bb.max.y), (bb.max.x, bb.min.y)].map(|(x, y)| to_f(x, y));
        let (pu0, pu1) = (pts.iter().map(|p| p.0).fold(f32::MAX, f32::min) - 1.2, pts.iter().map(|p| p.0).fold(f32::MIN, f32::max) + 1.2);
        let (pv0, pv1) = (pts.iter().map(|p| p.1).fold(f32::MAX, f32::min) - 1.2, pts.iter().map(|p| p.1).fold(f32::MIN, f32::max) + 1.2);
        for j in ((f.y0 - pv1) * SPPM).max(0.0) as usize..(((f.y0 - pv0) * SPPM) as usize).min(fh) {
            for i in ((pu0 - f.x0) * SPPM).max(0.0) as usize..(((pu1 - f.x0) * SPPM) as usize).min(fw) { seed[j * fw + i] = true; seeded = true; }
        }
    }
    let core = site.expand(0.5);
    let mut keep = vec![false; n];
    for p in pieces(&area, fw, fh) {
        if p.iter().any(|&k| if seeded { seed[k] } else { in_box(k, &core) }) { for k in p { keep[k] = true; } }
    }
    // ramps, garages a little lower, tunnels: from there, follow roofed open space that slopes and steps away (not
    // as far as the next floor); past the site building only under a low ceiling (a tunnel, not a tree)
    // bounds at the passage's own height: faces cut every half metre, read 0.75 and 1.4 m over each spot's floor
    let levels: Vec<Vec<bool>> = (0..12).map(|i| close(&at_span(-2.4 + 0.5 * i as f32, 0.0), fw, fh, 1)).collect();
    let local = |k: usize, over: f32| -> bool {
        let i = ((top[k] + over - (b - 2.4)) / 0.5).round();
        i >= 0.0 && (i as usize) < levels.len() && levels[i as usize][k]
    };
    let reach: Vec<bool> = (0..n).map(|k| {
        let z = top[k];
        keep[k] || (z.is_finite() && !local(k, 0.75) && !local(k, 1.4) && z >= b - 2.4 && z <= b + 1.5 && ceil[k].is_finite() && ceil[k] - z >= 1.5
            && (in_box(k, &site2) || ceil[k] - z <= 4.5))
    }).collect();
    if let Ok(pts) = std::env::var("R6_PROBE") {
        for pt in pts.split(';') {
            let v: Vec<usize> = pt.split(',').filter_map(|x| x.parse().ok()).collect();
            if v.len() != 2 || v[0] >= fw || v[1] >= fh { continue; }
            let k = v[1] * fw + v[0];
            eprintln!("{} {pt}: floor {:.2} top {:.2} roof {:.2} ceil {:.2} local {} {} barrier {} area {} keep {} reach {}", s.name,
                floor[k] - b, top[k] - b, roof[k] - b, ceil[k] - b, local(k, 0.75), local(k, 1.4), barrier[k], area[k], keep[k], reach[k]);
        }
    }
    // a gate or a door frame is a single face, a wall is thicker: pass through barriers up to 3 px (0.19 m)
    let near = grow(&keep, fw, fh, 3);
    for p in pieces(&reach, fw, fh) {
        if p.iter().any(|&k| near[k]) { for k in p { keep[k] = true; } }
    }
    let zone = grow(&keep, fw, fh, (M_WALLS * SPPM) as usize);
    if let Ok(dir) = std::env::var("R6_DEBUG") {
        let d = Simple { name: String::new(), lo: None, hi: None, base: b, width: fw, height: fh, x0: 0.0, y0: 0.0,
            cls: (0..n).map(|k| if keep[k] { C_IN } else if seed[k] { C_SOFT } else if reach[k] { C_RAIL } else if area[k] { C_OUT } else if barrier[k] { C_WALL } else { C_NONE }).collect() };
        let _ = std::fs::write(format!("{dir}/{}-keep.png", s.name), d.image_png());
    }

    // stairs: three steps or more in a row, a step's rise (10-38 cm) and run (19-45 cm) apart, all the same way
    let mut edge_u = vec![false; n];
    let mut edge_v = vec![false; n];
    let mut tread = vec![false; n];
    let scan = |line: &[usize], edge: &mut Vec<bool>, tread: &mut Vec<bool>| {
        let mut steps: Vec<(usize, i8)> = Vec::new(); // (position along the line, rise sign)
        for p in 0..line.len() - 1 {
            let (a, c) = (top[line[p]], top[line[p + 1]]);
            if !a.is_finite() || !c.is_finite() || a < b - 4.5 || c < b - 4.5 { continue; }
            let d = c - a;
            if d.abs() >= 0.1 && d.abs() <= 0.38 { steps.push((p, if d > 0.0 { 1 } else { -1 })); }
        }
        let mut q = 0;
        while q < steps.len() {
            let mut r = q;
            while r + 1 < steps.len() && steps[r + 1].1 == steps[q].1 && (3..=7).contains(&(steps[r + 1].0 - steps[r].0)) { r += 1; }
            if r - q >= 2 {
                for t in q..=r { let p = steps[t].0; let lo = if steps[t].1 > 0 { line[p] } else { line[p + 1] }; edge[lo] = true; }
                for p in steps[q].0.saturating_sub(1)..=(steps[r].0 + 2).min(line.len() - 1) { tread[line[p]] = true; }
            }
            q = r + 1;
        }
    };
    for j in 0..fh { let line: Vec<usize> = (0..fw).map(|i| j * fw + i).collect(); scan(&line, &mut edge_u, &mut tread); }
    for i in 0..fw { let line: Vec<usize> = (0..fh).map(|j| j * fw + i).collect(); scan(&line, &mut edge_v, &mut tread); }
    // a staircase's treads are the steps' span on both axes' scans; keep only the edges whose step runs across them
    let tread: Vec<bool> = (0..n).map(|k| tread[k] && zone[k] && !(top[k] < b + 0.5 && o_sill[k] && o_mid[k] && o_head[k])).collect();
    // each step is one straight line across its staircase: a staircase's steps run one way (its edges across the
    // other way are its sides and landings), and each step's edge pixels become the straight line that fits them,
    // along the grid when within 15 degrees of it
    let mut stair = vec![false; n];
    for p in pieces(&tread, fw, fh) {
        let eu = p.iter().filter(|&&k| edge_u[k]).count();
        let ev = p.iter().filter(|&&k| edge_v[k]).count();
        let across_u = eu >= ev; // steps found along rows: each step's edge runs down a column
        // a winding or diagonal flight shows its steps to both scans: each step's edge is both sets together
        let both = eu.min(ev) as f32 >= 0.4 * eu.max(ev) as f32;
        let sel: Vec<usize> = p.iter().copied().filter(|&k| if both { edge_u[k] || edge_v[k] } else if across_u { edge_u[k] } else { edge_v[k] }).collect();
        let mut m = vec![false; n];
        for &k in &sel { m[k] = true; }
        // only this staircase's pixels: work in its bounding box
        let (i0, i1, j0, j1) = bbox(&p, fw);
        let (bw, bh) = (i1 - i0 + 1, j1 - j0 + 1);
        let sub: Vec<bool> = (0..bw * bh).map(|q| m[(j0 + q / bw) * fw + i0 + q % bw]).collect();
        // a step's edge pixels, in pieces (a winding step's edge comes in several): fit each, join the ones on one
        // line, fit again
        let fit = |pts: &[(f32, f32)]| -> ((f32, f32), (f32, f32), f32, f32) {
            let cnt = pts.len() as f32;
            let (mx, my) = (pts.iter().map(|p| p.0).sum::<f32>() / cnt, pts.iter().map(|p| p.1).sum::<f32>() / cnt);
            let (mut sxx, mut syy, mut sxy) = (0f32, 0f32, 0f32);
            for p in pts { sxx += (p.0 - mx) * (p.0 - mx); syy += (p.1 - my) * (p.1 - my); sxy += (p.0 - mx) * (p.1 - my); }
            let phi = 0.5 * (2.0 * sxy).atan2(sxx - syy);
            let d = (phi.cos(), phi.sin());
            let (lo, hi) = pts.iter().map(|p| (p.0 - mx) * d.0 + (p.1 - my) * d.1).fold((f32::MAX, f32::MIN), |(a, b), t| (a.min(t), b.max(t)));
            ((mx, my), d, lo, hi)
        };
        let mut frags: Vec<Vec<(f32, f32)>> = pieces8(&sub, bw, bh).into_iter()
            .map(|l| l.iter().map(|&q| ((q % bw) as f32, (q / bw) as f32)).collect()).collect();
        loop {
            let mut joined = false;
            'outer: for x in 0..frags.len() {
                for y in x + 1..frags.len() {
                    if frags[x].len() < 2 || frags[y].len() < 2 { continue; }
                    let ((ax, ay), da, alo, ahi) = fit(&frags[x]);
                    let ((bx, by), db, blo, bhi) = fit(&frags[y]);
                    let cosd = (da.0 * db.0 + da.1 * db.1).abs();
                    let off = ((bx - ax) * -da.1 + (by - ay) * da.0).abs();
                    let t = (bx - ax) * da.0 + (by - ay) * da.1;
                    let r = (bhi - blo) / 2.0;
                    let gap = (t - r - ahi).max(alo - (t + r)).max(0.0);
                    if cosd > 0.98 && off < 1.6 && gap < 6.0 {
                        let mut b2 = frags.swap_remove(y);
                        frags[x].append(&mut b2);
                        joined = true;
                        break 'outer;
                    }
                }
            }
            if !joined { break; }
        }
        for pts in frags {
            if pts.len() < 4 { continue; }
            let ((mx, my), mut d, lo, hi) = fit(&pts);
            if hi - lo < 3.0 { continue; }
            // a winding flight's edge pixels come in scraps: only a line across most of the flight is a step
            if both && hi - lo < (0.5 * bw.min(bh) as f32).max(8.0) { continue; }
            // along the grid when within 15 degrees of it
            let (mut cx, mut cy) = (mx, my);
            if d.0.abs() >= 0.966 { d = (d.0.signum(), 0.0); cy = my.round(); }
            else if d.1.abs() >= 0.966 { d = (0.0, d.1.signum()); cx = mx.round(); }
            // a slanted line on a pixel grid is a staircase of pixels: the winding part of a flight goes undrawn
            else { continue; }
            let pa = (cx + d.0 * lo + i0 as f32, cy + d.1 * lo + j0 as f32);
            let pb = (cx + d.0 * hi + i0 as f32, cy + d.1 * hi + j0 as f32);
            put_line(&mut stair, fw, fh, pa, pb);
        }
    }
    let stair: Vec<bool> = (0..n).map(|k| stair[k] && zone[k]).collect();

    // through the wall at chest height (open, or only a window's frame and lattice, well thinner than the wall),
    // over a sill as thick as a wall: a window or a half wall. The solid across is measured from both sides.
    let through = |k: usize| {
        let (x, y) = fworld(k);
        [(cs, sn), (-sn, cs)].iter().any(|&(dx, dy)| {
            let thick = |z: f32| -> f32 {
                let (p, q) = (crate::geom::v3(x - dx * 0.8, y - dy * 0.8, b + z), crate::geom::v3(x + dx * 0.8, y + dy * 0.8, b + z));
                match (level.solid.first_hit(p, q), level.solid.first_hit(q, p)) {
                    (Some(t0), Some(t1)) => (1.6 * (1.0 - t0 - t1)).max(0.0),
                    _ => 0.0,
                }
            };
            let sill = thick(0.45);
            sill >= 0.2 && [1.15, 1.3, 1.45, 1.6].iter().any(|&z| { let t = thick(z); t < 0.2 && t < sill * 0.6 })
        })
    };
    let mut wall = vec![false; n];
    let mut low = vec![false; n];
    let mut win = vec![false; n];
    for k in 0..n {
        if !zone[k] || tread[k] { continue; }
        // a window: a sill and a lintel with an opening between (frames and bars fill some heights, not all)
        // open at chest height over a sill: a window if a lintel hangs under the rooms' ceilings, else a half wall
        if (o_sill[k] || o_low[k]) && through(k) {
            let (i, j) = ((k % fw) as i64, (k / fw) as i64);
            let d = (0.7 * SPPM) as i64;
            let mut ceil: Vec<f32> = [(d, 0), (-d, 0), (0, d), (0, -d)].iter().filter_map(|&(di, dj)| f.idx(i + di, j + dj)).map(|q| roof[q]).filter(|z| z.is_finite()).collect();
            ceil.sort_by(f32::total_cmp);
            let room = ceil.get(ceil.len().saturating_sub(1) / 2).copied().unwrap_or(f32::INFINITY);
            if roof[k] + 0.25 < room { win[k] = true; } else { low[k] = true; }
        }
        // one cutoff: what stands at head height (and under it) is a wall, what stops under it is low cover
        else if o_head[k] && (o_mid[k] || o_mid2[k] || o_top[k]) { wall[k] = true; }
        else if (o_low[k] || o_mid[k] || o_mid2[k]) && !o_head[k] { low[k] = true; }
    }
    // a tunnel, a sewer, a ramp sits above or below this floor's cuts: its rock and its walls are what borders it
    // (and a passage out past the building at the floor's own height: rock does not pair into solids either)
    // (inside the building only below it: a surface above the floor there is a bed or a table, not a passage)
    // (outside it only under a tunnel's low ceiling: a roofed walk in a garden is not a tunnel)
    let off: Vec<bool> = (0..n).map(|k| keep[k] && top[k].is_finite() && (top[k] < b - 0.5 || (!in_box(k, &site2) && ((top[k] - b).abs() > 0.5 || ceil[k] - top[k] <= 3.2)))).collect();
    let rim = grow(&off, fw, fh, 8);
    for k in 0..n { if rim[k] && !keep[k] && !tread[k] { wall[k] = true; win[k] = false; low[k] = false; } }
    // walls: drop trim and pilasters (a piece shorter than 30 cm both ways), fill hairline gaps, drop specks
    let runs = |m: &[bool], l: usize| -> Vec<bool> {
        let mut out = vec![false; n];
        for j in 0..fh { let mut i = 0; while i < fw { if !m[j * fw + i] { i += 1; continue; } let s0 = i; while i < fw && m[j * fw + i] { i += 1; } if i - s0 >= l { for x in s0..i { out[j * fw + x] = true; } } } }
        for i in 0..fw { let mut j = 0; while j < fh { if !m[j * fw + i] { j += 1; continue; } let s0 = j; while j < fh && m[j * fw + i] { j += 1; } if j - s0 >= l { for y in s0..j { out[y * fw + i] = true; } } } }
        out
    };
    // a wall whose faces did not pair up is two outlines: close the gap between them (up to half a metre)
    let mut wall = close(&runs(&wall, 5), fw, fh, 4);
    let solid2: Vec<bool> = (0..n).map(|k| { let (i, j) = (k % fw, k / fw); i + 1 < fw && j + 1 < fh && wall[k] && wall[k + 1] && wall[k + fw] && wall[k + fw + 1] }).collect();
    for k in 0..n { if wall[k] { let (i, j) = (k % fw, k / fw);
        let any = solid2[k] || (i > 0 && solid2[k - 1]) || (j > 0 && solid2[k - fw]) || (i > 0 && j > 0 && solid2[k - fw - 1]);
        if !any { wall[k] = false; } } }
    for p in pieces(&wall.clone(), fw, fh) { if (p.len() as f32) < 0.2 * SPPM * SPPM { for k in p { wall[k] = false; } } }
    // low cover: a piece worth hiding behind (a counter, a half wall), not a bomb or a chair
    let low = runs(&low, 4);
    let mut lowk = vec![false; n];
    for p in pieces(&low, fw, fh) {
        let (i0, i1, j0, j1) = bbox(&p, fw);
        let long = ((i1 - i0).max(j1 - j0) + 1) as f32 / SPPM;
        let fill = p.len() as f32 / ((i1 - i0 + 1) * (j1 - j0 + 1)) as f32;
        let short = ((i1 - i0).min(j1 - j0) + 1) as f32 / SPPM;
        // inside the building: what surrounds the piece (3 px out) is mostly the defenders' area
        let mut ring = (0usize, 0usize);
        for &k in &p {
            let (i, j) = ((k % fw) as i64, (k / fw) as i64);
            for (di, dj) in [(3, 0), (-3, 0), (0, 3), (0, -3)] {
                if let Some(q) = f.idx(i + di, j + dj) { if !low[q] { ring.0 += 1; if keep[q] { ring.1 += 1; } } }
            }
        }
        let inside = ring.1 * 2 >= ring.0.max(1);
        if inside && fill >= 0.45 && short >= 0.12 && (long >= 1.0 || p.len() as f32 >= 0.5 * SPPM * SPPM) { for k in p { if !wall[k] { lowk[k] = true; } } }
    }
    // windows: an opening in a wall, open on both sides (not a counter under cabinets), with wall at both ends (a
    // soft wall or the next pane counts)
    let mut soft = vec![false; n];
    for (shape, bb) in &level.shapes {
        if shape != "wall" || bb.min.z > b + H_MID || bb.max.z < b + H_MID { continue; }
        let pts = [(bb.min.x, bb.min.y), (bb.max.x, bb.max.y), (bb.min.x, bb.max.y), (bb.max.x, bb.min.y)].map(|(x, y)| to_f(x, y));
        let (pu0, pu1) = (pts.iter().map(|p| p.0).fold(f32::MAX, f32::min) - 0.15, pts.iter().map(|p| p.0).fold(f32::MIN, f32::max) + 0.15);
        let (pv0, pv1) = (pts.iter().map(|p| p.1).fold(f32::MAX, f32::min) - 0.15, pts.iter().map(|p| p.1).fold(f32::MIN, f32::max) + 0.15);
        for j in ((f.y0 - pv1) * SPPM).max(0.0) as usize..(((f.y0 - pv0) * SPPM) as usize).min(fh) {
            for i in ((pu0 - f.x0) * SPPM).max(0.0) as usize..(((pu1 - f.x0) * SPPM) as usize).min(fw) { soft[j * fw + i] = true; }
        }
    }
    let mut wink = vec![false; n];
    for p in pieces(&win, fw, fh) {
        let (i0, i1, j0, j1) = bbox(&p, fw);
        let (wd, ht) = ((i1 - i0 + 1) as f32 / SPPM, (j1 - j0 + 1) as f32 / SPPM);
        if wd.min(ht) > 1.0 || wd.max(ht) < 0.4 { continue; }
        let off = (0.45 * SPPM) as i64;
        let (mi, mj) = (((i0 + i1) / 2) as i64, ((j0 + j1) / 2) as i64);
        let open = |i: i64, j: i64| f.idx(i, j).is_some_and(|k| !o_mid[k] && !o_mid2[k]);
        let ok = if wd < ht { open(i0 as i64 - off, mj) && open(i1 as i64 + off, mj) } else { open(mi, j0 as i64 - off) && open(mi, j1 as i64 + off) };
        let stop = |i: i64, j: i64| f.idx(i, j).is_some_and(|k| wall[k] || soft[k] || (win[k] && !p.contains(&k)));
        let end = |at: &dyn Fn(i64) -> bool| (1..=4).any(|d| at(d));
        let ends = if wd < ht {
            end(&|d| (i0..=i1).any(|i| stop(i as i64, j0 as i64 - d))) && end(&|d| (i0..=i1).any(|i| stop(i as i64, j1 as i64 + d)))
        } else {
            end(&|d| (j0..=j1).any(|j| stop(i0 as i64 - d, j as i64))) && end(&|d| (j0..=j1).any(|j| stop(i1 as i64 + d, j as i64)))
        };
        let ok = ok && ends;
        if ok { for k in p { wink[k] = true; } } else { for k in p { if o_head[k] || o_mid[k] || o_mid2[k] { wall[k] = true; } } }
    }

    // a solid block standing alone inside the rooms (a locomotive, a display case) is cover, not a wall: a wall
    // runs into others or bounds the area
    for p in pieces(&wall.clone(), fw, fh) {
        let (i0, i1, j0, j1) = bbox(&p, fw);
        let (a, c) = ((i1 - i0 + 1) as f32 / SPPM, (j1 - j0 + 1) as f32 / SPPM);
        let (long, short) = (a.max(c), a.min(c));
        let fill = p.len() as f32 / ((i1 - i0 + 1) * (j1 - j0 + 1)) as f32;
        if short < 0.6 || long < 1.5 || long > 8.0 || fill < 0.6 || (p.len() as f32) < 1.2 * SPPM * SPPM { continue; }
        let mut ring = (0usize, 0usize);
        for &k in &p {
            let (i, j) = ((k % fw) as i64, (k / fw) as i64);
            for (di, dj) in [(4, 0), (-4, 0), (0, 4), (0, -4)] {
                if let Some(q) = f.idx(i + di, j + dj) { if !wall[q] { ring.0 += 1; if keep[q] { ring.1 += 1; } } }
            }
        }
        if ring.0 > 0 && ring.1 as f32 >= 0.85 * ring.0 as f32 { for k in p { wall[k] = false; lowk[k] = true; } }
    }
    if let Ok(dir) = std::env::var("R6_DEBUG") {
        let d = Simple { name: String::new(), lo: None, hi: None, base: b, width: fw, height: fh, x0: 0.0, y0: 0.0,
            cls: (0..n).map(|k| if wall[k] { C_WALL } else if keep[k] { C_IN } else if zone[k] { C_OUT } else { C_NONE }).collect() };
        let _ = std::fs::write(format!("{dir}/{}-wall0.png", s.name), d.image_png());
    }
    // away from the building only a tunnel's outline is drawn: other pieces out there are garden walls, sheds and
    // the next street's buildings
    let site4 = site.expand(4.0);
    let mut kept_near = vec![false; n];
    for k in 0..n { if in_box(k, &site4) || rim[k] { kept_near[k] = true; } }
    for m in [&mut wall, &mut lowk, &mut wink] {
        for p in pieces(&m.clone(), fw, fh) { if !p.iter().any(|&k| kept_near[k]) { for k in p { m[k] = false; } } }
    }
    // low cover is a piece standing in a room: one against a wall (a counter, a shelf, the wall's own trim) reads as
    // the wall, and in a tunnel there is none; what is kept is drawn solid
    let wall_near = grow(&wall, fw, fh, 2);
    for p in pieces(&lowk.clone(), fw, fh) {
        if p.iter().any(|&k| wall_near[k] || rim[k] || !in_box(k, &site2)) { for k in p { lowk[k] = false; } continue; }
        let (i0, i1, j0, j1) = bbox(&p, fw);
        let fill = p.len() as f32 / ((i1 - i0 + 1) * (j1 - j0 + 1)) as f32;
        if fill >= 0.55 { for j in j0..=j1 { for i in i0..=i1 { lowk[j * fw + i] = true; } } }
    }
    let lowk = close(&lowk, fw, fh, 2);
    // a tunnel is its outline: pieces standing inside it (rocks, crates) are not walls
    for p in pieces(&wall.clone(), fw, fh) {
        if p.iter().any(|&k| in_box(k, &site2)) { continue; }
        let mut ring = (0usize, 0usize);
        for &k in &p {
            let (i, j) = ((k % fw) as i64, (k / fw) as i64);
            for (di, dj) in [(3, 0), (-3, 0), (0, 3), (0, -3)] {
                if let Some(q) = f.idx(i + di, j + dj) { if !wall[q] { ring.0 += 1; if keep[q] { ring.1 += 1; } } }
            }
        }
        if ring.0 > 0 && ring.1 as f32 >= 0.9 * ring.0 as f32 { for k in p { wall[k] = false; } }
    }
    // straight edges: bands along the axes become rectangles
    let wall = straighten(&wall, fw, fh, 8);
    let lowk: Vec<bool> = straighten(&lowk, fw, fh, 6).iter().enumerate().map(|(k, &x)| x && !wall[k]).collect();
    let wink: Vec<bool> = straighten(&wink, fw, fh, 4).iter().enumerate().map(|(k, &x)| x && !wall[k]).collect();
    if let Ok(dir) = std::env::var("R6_DEBUG") {
        let d = Simple { name: String::new(), lo: None, hi: None, base: b, width: fw, height: fh, x0: 0.0, y0: 0.0,
            cls: (0..n).map(|k| if wall[k] { C_WALL } else if keep[k] { C_IN } else if zone[k] { C_OUT } else { C_NONE }).collect() };
        let _ = std::fs::write(format!("{dir}/{}-wall.png", s.name), d.image_png());
    }

    // the world grid: what was drawn (the site's bounds span every floor), else the site itself
    let mut wb = Aabb::empty();
    for k in 0..n { if zone[k] && (wall[k] || lowk[k]) { let (x, y) = fworld(k); wb.grow(crate::geom::v3(x, y, b)); } }
    let wb = if wb.min.x <= wb.max.x { wb.expand(1.0) } else { site.expand(2.0) };
    let g = Grid { w: ((wb.max.x - wb.min.x) * SPPM).ceil() as usize, h: ((wb.max.y - wb.min.y) * SPPM).ceil() as usize, x0: wb.min.x, y0: wb.max.y, ppm: SPPM };
    let gn = g.w * g.h;
    let mut cls = vec![C_NONE; gn];
    for j in 0..g.h {
        for i in 0..g.w {
            let (x, y) = (g.x0 + (i as f32 + 0.5) / SPPM, g.y0 - (j as f32 + 0.5) / SPPM);
            let (u, v) = to_f(x, y);
            let (fi, fj) = (((u - f.x0) * SPPM).floor(), ((f.y0 - v) * SPPM).floor());
            if fi < 0.0 || fj < 0.0 || fi as usize >= fw || fj as usize >= fh { continue; }
            let k = fj as usize * fw + fi as usize;
            cls[j * g.w + i] = if wall[k] { C_WALL } else if wink[k] { C_GLASS } else if lowk[k] { C_RAIL } else if stair[k] { C_STEP } else { C_NONE };
        }
    }
    // soft walls and railings: a band along the panel's long side, in the building's axes
    let band = |cls: &mut Vec<u8>, bb: &Aabb, c: u8, half: f32| {
        let pts = [(bb.min.x, bb.min.y), (bb.max.x, bb.min.y), (bb.min.x, bb.max.y), (bb.max.x, bb.max.y)].map(|(x, y)| to_f(x, y));
        let (pu0, pu1) = (pts.iter().map(|p| p.0).fold(f32::MAX, f32::min), pts.iter().map(|p| p.0).fold(f32::MIN, f32::max));
        let (pv0, pv1) = (pts.iter().map(|p| p.1).fold(f32::MAX, f32::min), pts.iter().map(|p| p.1).fold(f32::MIN, f32::max));
        let quad: [(f32, f32); 4] = if (pu1 - pu0) >= (pv1 - pv0) * 3.0 {
            let mv = (pv0 + pv1) / 2.0; [(pu0, mv - half), (pu1, mv - half), (pu1, mv + half), (pu0, mv + half)]
        } else if (pv1 - pv0) >= (pu1 - pu0) * 3.0 {
            let mu = (pu0 + pu1) / 2.0; [(mu - half, pv0), (mu + half, pv0), (mu + half, pv1), (mu - half, pv1)]
        } else {
            let (fa, fc) = (to_f(bb.min.x, bb.min.y), to_f(bb.max.x, bb.max.y));
            let (dx, dy) = (fc.0 - fa.0, fc.1 - fa.1);
            let l = dx.hypot(dy).max(1e-3);
            let (nx, ny) = (-dy / l * half, dx / l * half);
            [(fa.0 + nx, fa.1 + ny), (fc.0 + nx, fc.1 + ny), (fc.0 - nx, fc.1 - ny), (fa.0 - nx, fa.1 - ny)]
        };
        let wq: Vec<(f32, f32)> = quad.iter().map(|p| { let (x, y) = to_w(p.0, p.1); ((x - g.x0) * SPPM, (g.y0 - y) * SPPM) }).collect();
        let (y0, y1) = (wq.iter().map(|p| p.1).fold(f32::MAX, f32::min).max(0.0) as usize, (wq.iter().map(|p| p.1).fold(f32::MIN, f32::max).max(0.0) as usize).min(g.h - 1));
        for j in y0..=y1 {
            let yc = j as f32 + 0.5;
            let mut xs = Vec::new();
            for k in 0..4 { let (a, c) = (wq[k], wq[(k + 1) % 4]); if (a.1 <= yc) != (c.1 <= yc) { xs.push(a.0 + (yc - a.1) / (c.1 - a.1) * (c.0 - a.0)); } }
            xs.sort_by(f32::total_cmp);
            for p in xs.chunks_exact(2) {
                for i in ((p[0] - 0.5).ceil().max(0.0) as usize)..=((p[1] - 0.5).floor().max(0.0) as usize).min(g.w - 1) { cls[j * g.w + i] = c; }
            }
        }
    };
    for (shape, bb) in &level.shapes {
        if shape == "railing" && bb.min.z <= b + H_LOW && bb.max.z >= b + 0.3 { band(&mut cls, bb, C_RAIL, 0.06); }
    }
    let mut hatch = vec![false; gn];
    for (shape, bb) in &level.shapes {
        if shape == "hatch" && (bb.max.z - b).abs() < 0.5 {
            // a hatch opens into a room below (not onto the ground or a foundation), from inside the building
            let (x, y) = ((bb.min.x + bb.max.x) / 2.0, (bb.min.y + bb.max.y) / 2.0);
            let (u, v) = to_f(x, y);
            let inside = f.idx(((u - f.x0) * SPPM).floor() as i64, ((f.y0 - v) * SPPM).floor() as i64).is_some_and(|k| zone[k]);
            let room = room_below(level, x, y, b);
            if std::env::var("R6_HATCH").is_ok() { eprintln!("{} hatch ({x:.1},{y:.1}) inside {inside} room {room} size {:.2}x{:.2}x{:.2} top {:.2}", s.name, bb.max.x-bb.min.x, bb.max.y-bb.min.y, bb.max.z-bb.min.z, bb.max.z-b); }
            // a reinforceable hatch is one size (2.18 m square); smaller breakable floor panels are not hatches
            let size = (bb.max.x - bb.min.x - 2.18).abs() < 0.2 && (bb.max.y - bb.min.y - 2.18).abs() < 0.2;
            if inside && room && size { g.outline(&mut hatch, bb, 1.5); }
        }
        if shape == "wall" && bb.min.z <= b + H_MID && bb.max.z >= b + H_MID { band(&mut cls, bb, C_SOFT, 0.17); }
    }
    for k in 0..gn { if hatch[k] && matches!(cls[k], C_NONE | C_STEP) { cls[k] = C_HATCH; } }
    Simple { name: s.name.clone(), lo: s.lo, hi: s.hi, base: b, width: g.w, height: g.h, x0: g.x0, y0: g.y0, cls }
}

pub fn draw_minimal_all(level: &Level, storeys: Option<Vec<Storey>>) -> Vec<Simple> {
    let storeys = storeys.filter(|s| !s.is_empty()).unwrap_or_else(|| auto_storeys(level));
    storeys.iter().map(|s| draw_minimal(level, s)).collect()
}
