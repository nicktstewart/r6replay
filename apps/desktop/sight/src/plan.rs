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
pub const VERSION: u32 = 1;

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
    let storeys = storeys.filter(|s| !s.is_empty()).unwrap_or_else(|| auto_storeys(level));
    let mut drawn: Vec<Plan> = storeys.iter().map(|s| draw(level, s)).collect();
    let pad = (8.0 * PPM) as usize;
    let frame = drawn.iter().filter_map(|p| p.indoor).reduce(|a, b| (a.0.min(b.0), a.1.min(b.1), a.2.max(b.2), a.3.max(b.3)))
        .map(|(a, b, c, d)| (a.saturating_sub(pad), b.saturating_sub(pad), c + pad, d + pad));
    if let Some(fr) = frame { for p in &mut drawn { p.crop(fr); } }
    drawn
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
    zs.iter().filter(|x| x.0 >= first && x.0 <= first + 0.4).max_by(|a, b| a.1.total_cmp(&b.1)).unwrap().0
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

struct Grid { w: usize, h: usize, x0: f32, y0: f32 }

impl Grid {
    fn px(&self, x: f32, y: f32) -> (f32, f32) { ((x - self.x0) * PPM, (self.y0 - y) * PPM) }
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
fn cut(t: &Tri, c: f32) -> Option<((f32, f32), (f32, f32))> {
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

/// Draws one floor.
pub fn draw(level: &Level, s: &Storey) -> Plan {
    let b = base(level, s.lo, s.hi);
    let area = level.building.expand(MARGIN);
    let g = Grid { w: ((area.max.x - area.min.x) * PPM).ceil() as usize, h: ((area.max.y - area.min.y) * PPM).ceil() as usize, x0: area.min.x, y0: area.max.y };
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
            g.line(&mut wall, a, c, 0.8);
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
            "hatch" if (bb.max.z - b).abs() < 0.5 => g.outline(&mut hatch, bb, 1.2),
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

    // step lines: where the floor's height crosses a 25 cm step between neighbours (stairs, ramps, thresholds),
    // not where it drops by more than a step (a wall's foot, a ledge)
    let step = |z: f32| ((z - b) / 0.25).floor() as i32;
    let mut steps = vec![false; n];
    for j in 0..g.h.saturating_sub(1) {
        for i in 0..g.w - 1 {
            let ix = j * g.w + i;
            let z = floor[ix];
            if !z.is_finite() || !roof[ix] || z < b - 5.0 { continue; }
            for nb in [ix + 1, ix + g.w] {
                let y = floor[nb];
                if y.is_finite() && (y - z).abs() < 0.45 && step(y) != step(z) { steps[ix] = true; }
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
    Plan { name: s.name.clone(), lo: s.lo, hi: s.hi, base: b, width: g.w, height: g.h, x0: g.x0, y0: g.y0, rgba, indoor }
}
