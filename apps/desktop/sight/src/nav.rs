//! A walkable grid from the level: 1 m cells on the upward faces of the structure, ground and plates, kept where a
//! player has room to stand, joined to their neighbours when nothing solid (or an unbroken soft wall) stands
//! between them at knee and chest height. Distances along it are walking distances, not straight lines through
//! walls. Built once per level; a round's passable holes join it from the time they open (`Link`, `links`).

use crate::geom::{v3, Aabb, V3};
use crate::level::Level;
use std::collections::HashMap;

pub const CELL: f32 = 1.0;
const MARGIN: f32 = 15.0;
const STEP_UP: f32 = 0.55;
const HEADROOM: f32 = 1.45;

/// A way through a hole the round made: from its opening time, a to b (and back, unless it is a drop).
#[derive(Clone, Copy, Debug)]
pub struct Link {
    pub t: f32,
    pub a: u32,
    pub b: u32,
    pub cost: u16,
    pub both: bool,
}

pub struct Nav {
    pub cells: Vec<V3>,
    /// neighbours with their cost in decimetres (10 straight, 14 diagonal)
    pub adj: Vec<Vec<(u32, u16)>>,
    cols: HashMap<(i32, i32), Vec<u32>>,
    /// roofed cells inside the building's extent (for map control)
    pub inside: Vec<bool>,
}

fn static_clear(level: &Level, a: V3, b: V3) -> bool {
    let d = b.sub(a);
    let inv = v3(1.0 / d.x, 1.0 / d.y, 1.0 / d.z);
    for p in &level.panels {
        if p.hatch { continue; }
        if p.bb.segment(a, inv, 1.0).is_some_and(|(t0, t1)| t0 > 1e-3 && t1 < 1.0 - 1e-3) { return false; }
    }
    !level.solid.blocked(a, b)
}

impl Nav {
    pub fn build(level: &Level) -> Nav {
        let region: Aabb = level.building.expand(MARGIN);
        let key = |x: f32, y: f32| ((x / CELL).floor() as i32, (y / CELL).floor() as i32);
        // candidate floor heights per column
        let mut cols: HashMap<(i32, i32), Vec<f32>> = HashMap::new();
        for t in &level.floors {
            let lo = t[0].min(t[1]).min(t[2]);
            let hi = t[0].max(t[1]).max(t[2]);
            if hi.x < region.min.x || lo.x > region.max.x || hi.y < region.min.y || lo.y > region.max.y { continue; }
            if hi.z < region.min.z - 3.0 || lo.z > region.max.z + 3.0 { continue; }
            let (k0, k1) = (key(lo.x, lo.y), key(hi.x, hi.y));
            for ix in k0.0..=k1.0 {
                for iy in k0.1..=k1.1 {
                    let (px, py) = ((ix as f32 + 0.5) * CELL, (iy as f32 + 0.5) * CELL);
                    // barycentric in xy
                    let (a, b, c) = (t[0], t[1], t[2]);
                    let den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
                    if den.abs() < 1e-9 { continue; }
                    let w0 = ((b.y - c.y) * (px - c.x) + (c.x - b.x) * (py - c.y)) / den;
                    let w1 = ((c.y - a.y) * (px - c.x) + (a.x - c.x) * (py - c.y)) / den;
                    let w2 = 1.0 - w0 - w1;
                    if w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4 { continue; }
                    let z = w0 * a.z + w1 * b.z + w2 * c.z;
                    let e = cols.entry((ix, iy)).or_default();
                    if !e.iter().any(|&q| (q - z).abs() < 0.3) { e.push(z); }
                }
            }
        }
        let mut cells = Vec::new();
        let mut colmap: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
        let mut inside = Vec::new();
        let core = level.building.expand(1.0);
        let mut keys: Vec<_> = cols.keys().copied().collect();
        keys.sort();
        for k in keys {
            let (px, py) = ((k.0 as f32 + 0.5) * CELL, (k.1 as f32 + 0.5) * CELL);
            let mut zs = cols[&k].clone();
            zs.sort_by(|a, b| a.partial_cmp(b).unwrap());
            for z in zs {
                let foot = v3(px, py, z + 0.12);
                // room to stand: nothing within crouch height above the floor
                if level.solid.blocked(foot, foot.add(v3(0.0, 0.0, HEADROOM))) { continue; }
                let id = cells.len() as u32;
                cells.push(v3(px, py, z));
                // the building: under a roof (something solid within 8 m overhead) and within the panels' extent
                inside.push(core.contains(v3(px, py, z + 1.0)) && level.solid.blocked(foot.add(v3(0.0, 0.0, HEADROOM)), foot.add(v3(0.0, 0.0, 8.0))));
                colmap.entry(k).or_default().push(id);
            }
        }
        let mut adj: Vec<Vec<(u32, u16)>> = vec![Vec::new(); cells.len()];
        for (&k, ids) in &colmap {
            for &a in ids {
                let pa = cells[a as usize];
                for (dx, dy, cost) in [(1, 0, 10u16), (0, 1, 10), (1, 1, 14), (1, -1, 14)] {
                    let Some(nb) = colmap.get(&(k.0 + dx, k.1 + dy)) else { continue };
                    // the neighbour's floor closest in height
                    let Some(&b) = nb.iter().min_by(|x, y| (cells[**x as usize].z - pa.z).abs().partial_cmp(&(cells[**y as usize].z - pa.z).abs()).unwrap()) else { continue };
                    let pb = cells[b as usize];
                    if (pb.z - pa.z).abs() > STEP_UP * if cost == 14 { 1.4 } else { 1.0 } { continue; }
                    let lift = |p: V3, h: f32| p.add(v3(0.0, 0.0, h));
                    if !static_clear(level, lift(pa, 0.6), lift(pb, 0.6)) || !static_clear(level, lift(pa, 1.2), lift(pb, 1.2)) { continue; }
                    adj[a as usize].push((b, cost));
                    adj[b as usize].push((a, cost));
                }
            }
        }
        Nav { cells, adj, cols: colmap, inside }
    }

    /// The cell a player standing at p is on: the highest floor at or just below the feet, in p's column or one
    /// around it.
    pub fn locate(&self, p: V3) -> Option<u32> {
        let (ix, iy) = ((p.x / CELL).floor() as i32, (p.y / CELL).floor() as i32);
        let mut best: Option<(f32, u32)> = None;
        for r in 0i32..=2 {
            for dx in -r..=r {
                for dy in -r..=r {
                    if dx.abs().max(dy.abs()) != r { continue; }
                    let Some(ids) = self.cols.get(&(ix + dx, iy + dy)) else { continue };
                    for &id in ids {
                        let c = self.cells[id as usize];
                        let dz = p.z - c.z;
                        if !(-0.6..=1.2).contains(&dz) { continue; }
                        let score = dz.abs() + 0.7 * ((c.x - p.x).powi(2) + (c.y - p.y).powi(2)).sqrt();
                        if best.is_none_or(|b| score < b.0) { best = Some((score, id)); }
                    }
                }
            }
            if best.is_some() { break; }
        }
        best.map(|b| b.1)
    }

    /// The highest cell at or under p (down to `depth` m, up to 0.2 m over it), in p's column or one beside it.
    pub fn cell_under(&self, p: V3, depth: f32) -> Option<u32> {
        let (ix, iy) = ((p.x / CELL).floor() as i32, (p.y / CELL).floor() as i32);
        let mut best: Option<(f32, u32)> = None;
        for r in 0i32..=1 {
            for dx in -r..=r {
                for dy in -r..=r {
                    if dx.abs().max(dy.abs()) != r { continue; }
                    for &id in self.cols.get(&(ix + dx, iy + dy)).map(|v| v.as_slice()).unwrap_or(&[]) {
                        let z = self.cells[id as usize].z;
                        if z <= p.z + 0.2 && z >= p.z - depth && best.is_none_or(|b| z > b.0) { best = Some((z, id)); }
                    }
                }
            }
            if best.is_some() { break; }
        }
        best.map(|b| b.1)
    }

    /// Walking distance in decimetres from `from` to every cell (u32::MAX: unreachable), up to `limit` dm.
    pub fn field(&self, from: u32, limit: u32) -> Vec<u32> { self.field_with(from, limit, &[]) }

    /// The same, with links through holes (only those open by then: pass them filtered).
    pub fn field_with(&self, from: u32, limit: u32, links: &[Link]) -> Vec<u32> {
        let mut extra: HashMap<u32, Vec<(u32, u16)>> = HashMap::new();
        for l in links {
            extra.entry(l.a).or_default().push((l.b, l.cost));
            if l.both { extra.entry(l.b).or_default().push((l.a, l.cost)); }
        }
        let mut dist = vec![u32::MAX; self.cells.len()];
        // Dial's buckets: costs are 10 or 14
        let span = 1 + links.iter().map(|l| l.cost as usize).max().unwrap_or(0).max(14);
        let mut buckets: Vec<Vec<u32>> = vec![Vec::new(); span + 1];
        dist[from as usize] = 0;
        buckets[0].push(from);
        let mut d = 0u32;
        let mut pending = 1usize;
        while pending > 0 && d <= limit {
            let nb = buckets.len() as u32;
            let slot = (d % nb) as usize;
            while let Some(c) = buckets[slot].pop() {
                pending -= 1;
                if dist[c as usize] != d { continue; }
                let more = extra.get(&c).map(|v| v.as_slice()).unwrap_or(&[]);
                for &(n, w) in self.adj[c as usize].iter().chain(more) {
                    let nd = d + w as u32;
                    if nd < dist[n as usize] {
                        dist[n as usize] = nd;
                        buckets[(nd % nb) as usize].push(n);
                        pending += 1;
                    }
                }
            }
            d += 1;
        }
        dist
    }
}
