//! Vectors, a bounding volume hierarchy over triangles, and segment tests.

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

pub const fn v3(x: f32, y: f32, z: f32) -> V3 {
    V3 { x, y, z }
}

impl V3 {
    pub fn add(self, o: V3) -> V3 { v3(self.x + o.x, self.y + o.y, self.z + o.z) }
    pub fn sub(self, o: V3) -> V3 { v3(self.x - o.x, self.y - o.y, self.z - o.z) }
    pub fn mul(self, s: f32) -> V3 { v3(self.x * s, self.y * s, self.z * s) }
    pub fn dot(self, o: V3) -> f32 { self.x * o.x + self.y * o.y + self.z * o.z }
    pub fn cross(self, o: V3) -> V3 { v3(self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x) }
    pub fn len(self) -> f32 { self.dot(self).sqrt() }
    pub fn min(self, o: V3) -> V3 { v3(self.x.min(o.x), self.y.min(o.y), self.z.min(o.z)) }
    pub fn max(self, o: V3) -> V3 { v3(self.x.max(o.x), self.y.max(o.y), self.z.max(o.z)) }
    pub fn axis(self, a: usize) -> f32 { [self.x, self.y, self.z][a] }
    pub fn norm(self) -> V3 { let l = self.len(); if l > 0.0 { self.mul(1.0 / l) } else { self } }
}

#[derive(Clone, Copy, Debug)]
pub struct Aabb {
    pub min: V3,
    pub max: V3,
}

impl Aabb {
    pub fn empty() -> Aabb { Aabb { min: v3(f32::MAX, f32::MAX, f32::MAX), max: v3(f32::MIN, f32::MIN, f32::MIN) } }
    pub fn grow(&mut self, p: V3) { self.min = self.min.min(p); self.max = self.max.max(p); }
    pub fn join(&mut self, b: &Aabb) { self.min = self.min.min(b.min); self.max = self.max.max(b.max); }
    pub fn expand(&self, d: f32) -> Aabb { Aabb { min: self.min.sub(v3(d, d, d)), max: self.max.add(v3(d, d, d)) } }
    pub fn contains(&self, p: V3) -> bool {
        p.x >= self.min.x && p.x <= self.max.x && p.y >= self.min.y && p.y <= self.max.y && p.z >= self.min.z && p.z <= self.max.z
    }
    /// The segment's parameter range inside the box (from `o` along `d`, 0..1), if it passes through.
    pub fn segment(&self, o: V3, inv: V3, tmax: f32) -> Option<(f32, f32)> {
        let mut t0 = 0.0f32;
        let mut t1 = tmax;
        for a in 0..3 {
            let (lo, hi, oa, ia) = (self.min.axis(a), self.max.axis(a), o.axis(a), inv.axis(a));
            if ia.is_infinite() {
                if oa < lo || oa > hi { return None; }
                continue;
            }
            let (mut ta, mut tb) = ((lo - oa) * ia, (hi - oa) * ia);
            if ta > tb { std::mem::swap(&mut ta, &mut tb); }
            t0 = t0.max(ta);
            t1 = t1.min(tb);
            if t0 > t1 { return None; }
        }
        Some((t0, t1))
    }
}

pub type Tri = [V3; 3];

/// Does the segment o..o+d (t in 0..1) cross the triangle? Both faces count.
fn hits(t: &Tri, o: V3, d: V3) -> bool {
    let e1 = t[1].sub(t[0]);
    let e2 = t[2].sub(t[0]);
    let p = d.cross(e2);
    let det = e1.dot(p);
    if det.abs() < 1e-9 { return false; }
    let inv = 1.0 / det;
    let s = o.sub(t[0]);
    let u = s.dot(p) * inv;
    if !(0.0..=1.0).contains(&u) { return false; }
    let q = s.cross(e1);
    let v = d.dot(q) * inv;
    if v < 0.0 || u + v > 1.0 { return false; }
    let tt = e2.dot(q) * inv;
    tt > 1e-4 && tt < 1.0 - 1e-4
}

struct Node {
    bb: Aabb,
    /// leaf: first triangle and count; inner: left child index (right = left + 1), count 0
    first: u32,
    count: u32,
}

/// A BVH over triangles for "is anything between these two points" queries.
pub struct Bvh {
    tris: Vec<Tri>,
    /// a caller's tag per triangle (the level's node), in `tris` order
    pub tags: Vec<u32>,
    nodes: Vec<Node>,
}

impl Bvh {
    /// The triangles, in the order of `tags`.
    pub fn tris(&self) -> &[Tri] { &self.tris }

    pub fn new(mut tris: Vec<Tri>, tags: Vec<u32>) -> Bvh {
        let mut nodes = Vec::with_capacity(tris.len() / 2 + 1);
        if tris.is_empty() {
            return Bvh { tris, tags, nodes };
        }
        let centres: Vec<V3> = tris.iter().map(|t| t[0].add(t[1]).add(t[2]).mul(1.0 / 3.0)).collect();
        let mut order: Vec<u32> = (0..tris.len() as u32).collect();
        nodes.push(Node { bb: Aabb::empty(), first: 0, count: 0 });
        let mut stack = vec![(0usize, 0usize, tris.len())];
        while let Some((ni, lo, hi)) = stack.pop() {
            let mut bb = Aabb::empty();
            let mut cb = Aabb::empty();
            for &i in &order[lo..hi] {
                for p in tris[i as usize] { bb.grow(p); }
                cb.grow(centres[i as usize]);
            }
            nodes[ni].bb = bb;
            if hi - lo <= 4 {
                nodes[ni].first = lo as u32;
                nodes[ni].count = (hi - lo) as u32;
                continue;
            }
            let ext = cb.max.sub(cb.min);
            let a = if ext.x >= ext.y && ext.x >= ext.z { 0 } else if ext.y >= ext.z { 1 } else { 2 };
            let mid = (lo + hi) / 2;
            order[lo..hi].select_nth_unstable_by(mid - lo, |p, q| {
                centres[*p as usize].axis(a).partial_cmp(&centres[*q as usize].axis(a)).unwrap_or(std::cmp::Ordering::Equal)
            });
            let left = nodes.len();
            nodes.push(Node { bb: Aabb::empty(), first: 0, count: 0 });
            nodes.push(Node { bb: Aabb::empty(), first: 0, count: 0 });
            nodes[ni].first = left as u32;
            nodes[ni].count = 0;
            stack.push((left, lo, mid));
            stack.push((left + 1, mid, hi));
        }
        let sorted: Vec<Tri> = order.iter().map(|&i| tris[i as usize]).collect();
        let tags = if tags.len() == tris.len() { order.iter().map(|&i| tags[i as usize]).collect() } else { Vec::new() };
        tris = sorted;
        Bvh { tris, tags, nodes }
    }

    pub fn len(&self) -> usize { self.tris.len() }
    pub fn tri(&self, k: usize) -> Tri { self.tris[k] }
    pub fn is_empty(&self) -> bool { self.tris.is_empty() }

    /// True when any triangle lies between a and b.
    pub fn blocked(&self, a: V3, b: V3) -> bool {
        if self.nodes.is_empty() { return false; }
        let d = b.sub(a);
        let inv = v3(1.0 / d.x, 1.0 / d.y, 1.0 / d.z);
        let mut stack = [0u32; 64];
        let mut sp = 1;
        while sp > 0 {
            sp -= 1;
            let n = &self.nodes[stack[sp] as usize];
            if n.bb.segment(a, inv, 1.0).is_none() { continue; }
            if n.count > 0 {
                for t in &self.tris[n.first as usize..(n.first + n.count) as usize] {
                    if hits(t, a, d) { return true; }
                }
            } else if sp + 2 <= stack.len() {
                stack[sp] = n.first;
                stack[sp + 1] = n.first + 1;
                sp += 2;
            }
        }
        false
    }

    /// The nearest triangle hit along a..b, as a fraction of the segment (for probing floors and sills).
    pub fn first_hit(&self, a: V3, b: V3) -> Option<f32> { self.first_hit_at(a, b).map(|x| x.0) }

    /// The nearest hit and the triangle's index.
    pub fn first_hit_at(&self, a: V3, b: V3) -> Option<(f32, usize)> {
        if self.nodes.is_empty() { return None; }
        let d = b.sub(a);
        let inv = v3(1.0 / d.x, 1.0 / d.y, 1.0 / d.z);
        let mut best: Option<f32> = None;
        let mut which = 0usize;
        let mut stack = vec![0u32];
        while let Some(i) = stack.pop() {
            let n = &self.nodes[i as usize];
            let Some((t0, _)) = n.bb.segment(a, inv, best.unwrap_or(1.0)) else { continue };
            if best.is_some_and(|b| t0 > b) { continue; }
            if n.count > 0 {
                for k in n.first as usize..(n.first + n.count) as usize {
                    if let Some(tt) = hit_t(&self.tris[k], a, d) {
                        if best.is_none_or(|b| tt < b) { best = Some(tt); which = k; }
                    }
                }
            } else {
                stack.push(n.first);
                stack.push(n.first + 1);
            }
        }
        best.map(|b| (b, which))
    }
}

fn hit_t(t: &Tri, o: V3, d: V3) -> Option<f32> {
    let e1 = t[1].sub(t[0]);
    let e2 = t[2].sub(t[0]);
    let p = d.cross(e2);
    let det = e1.dot(p);
    if det.abs() < 1e-9 { return None; }
    let inv = 1.0 / det;
    let s = o.sub(t[0]);
    let u = s.dot(p) * inv;
    if !(0.0..=1.0).contains(&u) { return None; }
    let q = s.cross(e1);
    let v = d.dot(q) * inv;
    if v < 0.0 || u + v > 1.0 { return None; }
    let tt = e2.dot(q) * inv;
    (tt > 1e-4 && tt < 1.0).then_some(tt)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wall(x: f32) -> Vec<Tri> {
        // a 4 m square wall in the plane x = const
        let (a, b, c, d) = (v3(x, -2.0, 0.0), v3(x, 2.0, 0.0), v3(x, 2.0, 4.0), v3(x, -2.0, 4.0));
        vec![[a, b, c], [a, c, d]]
    }

    #[test]
    fn blocks_only_what_is_between() {
        let mut t = wall(5.0);
        t.extend(wall(20.0));
        let n = t.len();
        let b = Bvh::new(t, vec![0; n]);
        assert!(b.blocked(v3(0.0, 0.0, 1.5), v3(10.0, 0.0, 1.5)));
        assert!(!b.blocked(v3(0.0, 0.0, 1.5), v3(4.0, 0.0, 1.5)));
        assert!(!b.blocked(v3(6.0, 0.0, 1.5), v3(19.0, 0.0, 1.5)));
        // over the wall's top
        assert!(!b.blocked(v3(0.0, 0.0, 5.0), v3(10.0, 0.0, 5.0)));
        let h = b.first_hit(v3(0.0, 0.0, 1.0), v3(30.0, 0.0, 1.0)).unwrap();
        assert!((h * 30.0 - 5.0).abs() < 1e-3);
    }
}
