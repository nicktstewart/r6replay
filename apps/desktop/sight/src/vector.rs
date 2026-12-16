//! The clean floor plan as shapes, read from the level's faces rather than from a picture of them.
//!
//! A wall is two faces turned away from each other, parallel and a wall's thickness apart, at head height: that is
//! found exactly, so walls come out as straight centre lines at their true angle. Rock, terrain, pipes and trim do
//! not pair up that way, so they drop out; a pillar or a second skin beside a wall is absorbed into it. A long
//! straight face with nothing behind it (a basement wall against the earth) is a wall too. Windows are an opening at
//! chest height between a sill and a lintel; furniture (the level's breakable objects) is the smallest rectangle round
//! each piece's footprint. Steps, soft walls and hatches come from the drawn plan (`Simple`), which also says which
//! part of the map belongs to the floor.

use crate::geom::Tri;
use crate::level::Level;
use crate::plan::{cut, grow, pieces, Simple, C_NONE, SPPM};

/// angle in degrees [-0.5, 179.5), from, to (along the line), offset (across it), thickness
type Line = [f32; 5];

/// A face at one height: its segment's line and which way the face looks.
struct Face { ang: f32, t0: f32, t1: f32, off: f32, side: f32, len: f32 }

fn axes(ang: f32) -> ((f32, f32), (f32, f32)) {
    let r = ang.to_radians();
    ((r.cos(), r.sin()), (-r.sin(), r.cos()))
}
fn adiff(a: f32, b: f32) -> f32 { ((a - b + 90.0).rem_euclid(180.0) - 90.0).abs() }
fn dot(p: (f32, f32), q: (f32, f32)) -> f32 { p.0 * q.0 + p.1 * q.1 }

fn faces(tris: &[&Tri], z: f32) -> Vec<Face> {
    let mut out = Vec::new();
    for t in tris {
        let n = t[1].sub(t[0]).cross(t[2].sub(t[0]));
        let (nl, hl) = (n.len(), n.x.hypot(n.y));
        if nl <= 0.0 || hl <= 1e-9 || n.z.abs() / nl > 0.25 { continue; }
        let Some((a, c)) = cut(t, z) else { continue };
        let (dx, dy) = (c.0 - a.0, c.1 - a.1);
        let len = dx.hypot(dy);
        if len < 0.02 { continue; }
        let mut ang = dy.atan2(dx).to_degrees().rem_euclid(180.0);
        if ang >= 179.5 { ang -= 180.0; }
        let (u, v) = axes(ang);
        let (ta, tc) = (dot(a, u), dot(c, u));
        let side = if dot((n.x / hl, n.y / hl), v) > 0.0 { 1.0 } else { -1.0 };
        out.push(Face { ang, t0: ta.min(tc), t1: ta.max(tc), off: dot(a, v), side, len });
    }
    out
}

/// The solid between two faces turned away from each other, parallel and 6-60 cm apart.
fn pairs(f: &[Face]) -> Vec<Line> {
    let bin = |a: f32| a.round() as i32;
    let mut neg: std::collections::HashMap<i32, Vec<usize>> = std::collections::HashMap::new();
    for (i, x) in f.iter().enumerate() { if x.side < 0.0 { neg.entry(bin(x.ang)).or_default().push(i); } }
    for v in neg.values_mut() { v.sort_by(|a, b| f[*a].off.total_cmp(&f[*b].off)); }
    let mut out = Vec::new();
    for a in f.iter().filter(|x| x.side > 0.0) {
        for k in bin(a.ang) - 1..=bin(a.ang) + 1 {
            let Some(list) = neg.get(&k) else { continue };
            let lo = list.partition_point(|&j| f[j].off < a.off - 0.6);
            for &j in &list[lo..] {
                let c = &f[j];
                if c.off > a.off - 0.06 { break; }
                if adiff(a.ang, c.ang) > 1.0 { continue; }
                let (s, e) = (a.t0.max(c.t0), a.t1.min(c.t1));
                if e - s >= 0.05 { out.push([a.ang, s, e, (a.off + c.off) / 2.0, a.off - c.off]); }
            }
        }
    }
    out
}

/// Pieces on one line (same angle and offset) joined where the gap between them is at most `gap`.
fn merge(mut l: Vec<Line>, gap: f32) -> Vec<Line> {
    l.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[3].total_cmp(&b[3])));
    let mut used = vec![false; l.len()];
    let mut out = Vec::new();
    for k in 0..l.len() {
        if used[k] { continue; }
        let mut g: Vec<Line> = Vec::new();
        for j in k..l.len() {
            if used[j] { continue; }
            if l[j][0] - l[k][0] > 1.5 { break; }
            if adiff(l[j][0], l[k][0]) <= 1.5 && (l[j][3] - l[k][3]).abs() <= 0.12 { used[j] = true; g.push(l[j]); }
        }
        g.sort_by(|a, b| a[1].total_cmp(&b[1]));
        let mut cur: Vec<Line> = Vec::new();
        let flush = |cur: &mut Vec<Line>, out: &mut Vec<Line>| {
            if cur.is_empty() { return; }
            let w: f32 = cur.iter().map(|c| c[2] - c[1] + 1e-6).sum();
            let ang = cur.iter().map(|c| c[0] * (c[2] - c[1] + 1e-6)).sum::<f32>() / w;
            let off = cur.iter().map(|c| c[3] * (c[2] - c[1] + 1e-6)).sum::<f32>() / w;
            let mut th: Vec<f32> = cur.iter().map(|c| c[4]).collect();
            th.sort_by(f32::total_cmp);
            out.push([ang, cur.iter().map(|c| c[1]).fold(f32::MAX, f32::min), cur.iter().map(|c| c[2]).fold(f32::MIN, f32::max), off, th[th.len() / 2]]);
            cur.clear();
        };
        let mut end = f32::MIN;
        for x in g {
            if !cur.is_empty() && x[1] > end + gap { flush(&mut cur, &mut out); }
            end = if cur.is_empty() { x[2] } else { end.max(x[2]) };
            cur.push(x);
        }
        flush(&mut cur, &mut out);
    }
    // a wall whose ends sit at both sides of the 0/180 seam would be two lines: fine, both are drawn
    out
}

/// What of the lines `a` the lines `b` do not cover (same line), widened by `pad`.
fn subtract(a: &[Line], b: &[Line], pad: f32) -> Vec<Line> {
    let mut out = Vec::new();
    for x in a {
        let mut iv = vec![(x[1], x[2])];
        for y in b {
            if adiff(x[0], y[0]) > 2.0 || (x[3] - y[3]).abs() > 0.15 { continue; }
            let mut nv = Vec::new();
            for (s, e) in iv {
                if y[2] + pad <= s || y[1] - pad >= e { nv.push((s, e)); continue; }
                if y[1] - pad > s { nv.push((s, y[1] - pad)); }
                if y[2] + pad < e { nv.push((y[2] + pad, e)); }
            }
            iv = nv;
        }
        for (s, e) in iv { out.push([x[0], s, e, x[3], x[4]]); }
    }
    out
}

fn ends(l: &Line) -> [(f32, f32); 2] {
    let (u, v) = axes(l[0]);
    [(l[1] * u.0 + l[3] * v.0, l[1] * u.1 + l[3] * v.1), (l[2] * u.0 + l[3] * v.0, l[2] * u.1 + l[3] * v.1)]
}

/// Long straight faces along the building's axes with no wall behind them: a wall half a wall behind the face.
fn singles(f: &[Face], walls: &[Line], axis: f32) -> Vec<Line> {
    let l: Vec<Line> = f.iter().filter(|x| x.len > 0.15 && adiff(x.ang, axis).min(adiff(x.ang, axis + 90.0)) <= 2.0)
        .map(|x| [x.ang, x.t0, x.t1, x.off - x.side * 0.12, 0.24]).collect();
    merge(l, 0.15).into_iter().filter(|m| m[2] - m[1] >= 1.2 && !walls.iter().any(|w| adiff(m[0], w[0]) < 3.0 && (m[3] - w[3]).abs() < 0.45 && w[1] < m[2] - 0.2 && w[2] > m[1] + 0.2)).collect()
}

/// A short piece beside or across a longer wall (a pillar, trim, the wall's second skin) is part of it.
fn absorb(mut l: Vec<Line>) -> Vec<Line> {
    l.sort_by(|a, b| (b[2] - b[1]).total_cmp(&(a[2] - a[1])));
    let mut keep: Vec<Line> = Vec::new();
    for x in l {
        let ln = x[2] - x[1];
        let [p, q] = ends(&x);
        let mid = ((p.0 + q.0) / 2.0, (p.1 + q.1) / 2.0);
        let gone = if ln < 0.8 {
            keep.iter().any(|k| {
                if k[2] - k[1] <= ln { return false; }
                let (u, v) = axes(k[0]);
                let t = dot(mid, u);
                (dot(mid, v) - k[3]).abs() < 0.45 && t > k[1] - 0.3 && t < k[2] + 0.3
            })
        } else {
            keep.iter().any(|k| adiff(x[0], k[0]) < 3.0 && (x[3] - k[3]).abs() < 0.3 && k[1] - 0.1 <= x[1] && x[2] <= k[2] + 0.1)
        };
        if !gone { keep.push(x); }
    }
    keep
}

/// Each end goes to the centre line of the wall it runs into (extended or trimmed up to half a metre), and a wall
/// that stops just short of that point is taken to it too, so corners close.
fn joints(mut l: Vec<Line>) -> Vec<Line> {
    let reach = 0.5;
    for _ in 0..2 {
        for i in 0..l.len() {
            for e in [1, 2] {
                let a = l[i];
                let (u, v) = axes(a[0]);
                let p = (a[e] * u.0 + a[3] * v.0, a[e] * u.1 + a[3] * v.1);
                let mut best: Option<f32> = None;
                for (j, b) in l.iter().enumerate() {
                    if j == i || adiff(a[0], b[0]) < 30.0 { continue; }
                    let (ub, vb) = axes(b[0]);
                    let den = dot(u, vb);
                    if den.abs() < 1e-6 { continue; }
                    let s = (b[3] - dot(p, vb)) / den;
                    if s.abs() > reach { continue; }
                    let tb = dot((p.0 + s * u.0, p.1 + s * u.1), ub);
                    if tb < b[1] - reach || tb > b[2] + reach { continue; }
                    if best.is_none_or(|x| s.abs() < x.abs()) { best = Some(s); }
                }
                if let Some(s) = best { l[i][e] += s; }
            }
        }
    }
    for i in 0..l.len() {
        for e in [1, 2] {
            let a = l[i];
            let (u, v) = axes(a[0]);
            let p = (a[e] * u.0 + a[3] * v.0, a[e] * u.1 + a[3] * v.1);
            for j in 0..l.len() {
                let b = l[j];
                if j == i || adiff(a[0], b[0]) < 30.0 { continue; }
                let (ub, vb) = axes(b[0]);
                if (dot(p, vb) - b[3]).abs() > 0.05 { continue; }
                let tb = dot(p, ub);
                if tb > b[2] && tb <= b[2] + reach { l[j][2] = tb; } else if tb < b[1] && tb >= b[1] - reach { l[j][1] = tb; }
            }
        }
    }
    l
}

/// A piece touching nothing is a speck (short) or something standing outside (a fence, a sign, a wall of the next
/// building): rooms are walls that meet.
fn lonely(l: Vec<Line>) -> Vec<Line> {
    let keep: Vec<bool> = (0..l.len()).map(|i| {
        let a = &l[i];
        if a[2] - a[1] >= 3.0 { return true; }
        ends(a).iter().any(|&p| l.iter().enumerate().any(|(j, b)| {
            if j == i { return false; }
            let (ub, vb) = axes(b[0]);
            let t = dot(p, ub);
            (dot(p, vb) - b[3]).abs() < 0.3 && t > b[1] - 0.3 && t < b[2] + 0.3
        }))
    }).collect();
    l.into_iter().zip(keep).filter(|(_, k)| *k).map(|(x, _)| x).collect()
}

/// Furniture: each piece's footprint between knee and head height (5 cm cells), as the smallest rectangle round it,
/// along the building's axes when that is nearly as small.
fn objects(tris: &[&Tri], b: f32, s: &Simple, axis: f32) -> Vec<[(f32, f32); 4]> {
    let res = 0.05;
    let (x0, y1) = (s.x0, s.y0);
    let (gw, gh) = ((s.width as f32 / SPPM / res) as usize + 1, (s.height as f32 / SPPM / res) as usize + 1);
    let mut m = vec![false; gw * gh];
    for t in tris {
        let (zl, zh) = (t.iter().map(|p| p.z).fold(f32::MAX, f32::min), t.iter().map(|p| p.z).fold(f32::MIN, f32::max));
        if zh <= b + 0.25 || zl >= b + 1.6 || zl <= b - 0.5 { continue; }
        let p: Vec<(f32, f32)> = t.iter().map(|q| ((q.x - x0) / res, (y1 - q.y) / res)).collect();
        let (i0, i1) = (p.iter().map(|q| q.0).fold(f32::MAX, f32::min).floor().max(0.0) as usize, (p.iter().map(|q| q.0).fold(f32::MIN, f32::max).ceil() as i64).min(gw as i64 - 1));
        let (j0, j1) = (p.iter().map(|q| q.1).fold(f32::MAX, f32::min).floor().max(0.0) as usize, (p.iter().map(|q| q.1).fold(f32::MIN, f32::max).ceil() as i64).min(gh as i64 - 1));
        if i1 < 0 || j1 < 0 { continue; }
        let edge = |a: (f32, f32), c: (f32, f32), x: f32, y: f32| (c.0 - a.0) * (y - a.1) - (c.1 - a.1) * (x - a.0);
        let area = edge(p[0], p[1], p[2].0, p[2].1);
        for j in j0..=j1 as usize {
            for i in i0..=i1 as usize {
                let (x, y) = (i as f32 + 0.5, j as f32 + 0.5);
                let (e0, e1, e2) = (edge(p[0], p[1], x, y), edge(p[1], p[2], x, y), edge(p[2], p[0], x, y));
                // a face seen edge-on (a wall of the object) covers the cells it passes through
                let thin = area.abs() < 1.0;
                let inside = (e0 >= 0.0 && e1 >= 0.0 && e2 >= 0.0) || (e0 <= 0.0 && e1 <= 0.0 && e2 <= 0.0);
                let near = thin && [(p[0], p[1]), (p[1], p[2]), (p[2], p[0])].iter().any(|&(a, c)| {
                    let l = (c.0 - a.0).hypot(c.1 - a.1).max(1e-6);
                    let tt = (((x - a.0) * (c.0 - a.0) + (y - a.1) * (c.1 - a.1)) / (l * l)).clamp(0.0, 1.0);
                    (a.0 + tt * (c.0 - a.0) - x).hypot(a.1 + tt * (c.1 - a.1) - y) <= 0.75
                });
                if inside || near { m[j * gw + i] = true; }
            }
        }
    }
    // close gaps of up to 10 cm between a piece's parts
    let g = grow(&m, gw, gh, 2);
    let inv: Vec<bool> = g.iter().map(|x| !x).collect();
    let m: Vec<bool> = grow(&inv, gw, gh, 2).iter().map(|x| !x).collect();
    let mut out = Vec::new();
    for p in pieces(&m, gw, gh) {
        // a chair or a box is not worth drawing
        if (p.len() as f32) * res * res < 0.4 { continue; }
        let pts: Vec<(f32, f32)> = p.iter().map(|&k| (x0 + ((k % gw) as f32 + 0.5) * res, y1 - ((k / gw) as f32 + 0.5) * res)).collect();
        let mut best = (f32::MAX, 0.0, 0.0, 0.0, 0.0, 0.0);
        let mut angs: Vec<f32> = (0..45).map(|k| k as f32 * 2.0).collect();
        angs.push(axis.rem_euclid(90.0));
        for (n, &ang) in angs.iter().enumerate() {
            let (u, v) = axes(ang);
            let (mut a0, mut a1, mut c0, mut c1) = (f32::MAX, f32::MIN, f32::MAX, f32::MIN);
            for &q in &pts { let (a, c) = (dot(q, u), dot(q, v)); a0 = a0.min(a); a1 = a1.max(a); c0 = c0.min(c); c1 = c1.max(c); }
            let (a0, a1, c0, c1) = (a0 - res / 2.0, a1 + res / 2.0, c0 - res / 2.0, c1 + res / 2.0);
            let mut area = (a1 - a0) * (c1 - c0);
            if n == angs.len() - 1 { area *= 0.9; }
            if area < best.0 { best = (area, ang, a0, a1, c0, c1); }
        }
        let (area, ang, a0, a1, c0, c1) = best;
        // several pieces touching (a row of desks and a wall unit) make a rectangle mostly empty, and a big one is
        // a rug or a stage: neither is one block
        let fill = (p.len() as f32) * res * res / area.max(1e-6);
        if fill < 0.5 || area > 8.0 || (a1 - a0).min(c1 - c0) < 0.3 { continue; }
        let (u, v) = axes(ang);
        let at = |a: f32, c: f32| (a * u.0 + c * v.0, a * u.1 + c * v.1);
        out.push([at(a0, c0), at(a1, c0), at(a1, c1), at(a0, c1)]);
    }
    out
}

/// The clean plan of one drawn floor as shapes, in its picture's pixels (see `Simple::vector` for the format; walls,
/// windows and half walls are centre lines, furniture is quadrilaterals).
pub fn clean_vector(level: &Level, s: &Simple) -> serde_json::Value {
    let b = s.base;
    let (w, h) = (s.width, s.height);
    let (wx0, wx1, wy0, wy1) = (s.x0, s.x0 + w as f32 / SPPM, s.y0 - h as f32 / SPPM, s.y0);
    let all = level.solid.tris();
    let mut structure: Vec<&Tri> = Vec::new();
    let mut furniture: Vec<&Tri> = Vec::new();
    for (i, t) in all.iter().enumerate() {
        if t.iter().all(|p| p.x < wx0) || t.iter().all(|p| p.x > wx1) || t.iter().all(|p| p.y < wy0) || t.iter().all(|p| p.y > wy1) { continue; }
        let name = level.names.get(level.solid.tags[i] as usize).map(|s| s.as_str()).unwrap_or("");
        if name.starts_with("breakable:object") { furniture.push(t); }
        else if name.starts_with("structure") || name.starts_with("ground") || name.starts_with("plate") { structure.push(t); }
    }
    let head = faces(&structure, b + 1.75);
    // the building's axis: the length-weighted mode of the faces' directions
    let mut hist = [0f32; 90];
    for f in &head { hist[(f.ang.rem_euclid(90.0) as usize).min(89)] += f.len; }
    let axis = (0..90).max_by(|a, c| hist[*a].total_cmp(&hist[*c])).unwrap_or(0) as f32;
    let at = |z: f32| merge(pairs(&faces(&structure, b + z)), 0.3);
    let (chest, lintel) = (at(0.95), at(2.15));
    let mut wall = merge(pairs(&head), 0.3);
    let single = singles(&head, &wall, axis);
    wall.extend(single);
    // windows: open at head height, solid under (a sill) and over (a lintel)
    let win: Vec<Line> = subtract(&chest, &wall, 0.05).into_iter().filter(|x| x[2] - x[1] >= 0.4 && lintel.iter().any(|q| adiff(x[0], q[0]) < 2.0 && (x[3] - q[3]).abs() < 0.2 && q[1] < x[2] && q[2] > x[1])).collect();
    // half walls: solid at chest height only
    let low: Vec<Line> = subtract(&subtract(&chest, &wall, 0.05), &win, 0.05).into_iter().filter(|x| x[2] - x[1] >= 0.6).collect();
    let wall = lonely(joints(absorb(merge(wall, 0.3))));

    // only what belongs to this floor's drawing (its classes, 60 cm round)
    let drawn: Vec<bool> = s.cls.iter().map(|&c| c != C_NONE).collect();
    let zone = grow(&drawn, w, h, 10);
    let px = |p: (f32, f32)| ((p.0 - s.x0) * SPPM, (s.y0 - p.1) * SPPM);
    let inzone = |p: (f32, f32)| { let (x, y) = px(p); x >= 0.0 && y >= 0.0 && (x as usize) < w && (y as usize) < h && zone[y as usize * w + x as usize] };
    let frac = |l: &Line| { let [p, q] = ends(l); (0..9).filter(|&k| { let t = k as f32 / 8.0; inzone((p.0 + t * (q.0 - p.0), p.1 + t * (q.1 - p.1))) }).count() as f32 / 9.0 };
    let lines = |l: &[Line]| -> Vec<[f32; 4]> {
        l.iter().filter(|x| frac(x) >= 0.6).map(|x| { let [p, q] = ends(x); let (a, c) = (px(p), px(q)); [a.0, a.1, c.0, c.1] }).collect()
    };
    // a curved wall is many short straight pieces: join the ends that nearly meet at a small angle
    let kept: Vec<Line> = wall.iter().filter(|x| frac(x) >= 0.6).copied().collect();
    let mut bends: Vec<[f32; 4]> = Vec::new();
    for i in 0..kept.len() {
        for j in i + 1..kept.len() {
            let d = adiff(kept[i][0], kept[j][0]);
            if !(3.0..=60.0).contains(&d) { continue; }
            for p in ends(&kept[i]) { for q in ends(&kept[j]) {
                let g = (p.0 - q.0).hypot(p.1 - q.1);
                if g > 0.02 && g < 0.45 { let (a, c) = (px(p), px(q)); bends.push([a.0, a.1, c.0, c.1]); }
            } }
        }
    }
    let objs: Vec<[[f32; 2]; 4]> = objects(&furniture, b, s, axis).into_iter()
        .filter(|o| inzone(((o[0].0 + o[2].0) / 2.0, (o[0].1 + o[2].1) / 2.0)))
        .map(|o| o.map(|p| { let (x, y) = px(p); [x, y] })).collect();
    let mut v = s.vector();
    let mut wl = lines(&wall);
    wl.extend(bends);
    v["wallLines"] = serde_json::json!(wl);
    v["windowLines"] = serde_json::json!(lines(&win));
    v["lowLines"] = serde_json::json!(lines(&low));
    v["objects"] = serde_json::json!(objs);
    for k in ["wall", "window", "low"] { v[k] = serde_json::json!([]); }
    v
}
