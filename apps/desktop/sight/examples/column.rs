// Everything over one spot: cargo run --release --example column -- <level.glb> <x> <y>
use r6_sight::level;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let lv = level::load(std::path::Path::new(&a[1])).unwrap();
    let (x, y): (f32, f32) = (a[2].parse().unwrap(), a[3].parse().unwrap());
    let inside = |t: &r6_sight::geom::Tri| {
        let s = |p: &r6_sight::geom::V3, q: &r6_sight::geom::V3| (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
        let (d0, d1, d2) = (s(&t[0], &t[1]), s(&t[1], &t[2]), s(&t[2], &t[0]));
        (d0 >= 0.0 && d1 >= 0.0 && d2 >= 0.0) || (d0 <= 0.0 && d1 <= 0.0 && d2 <= 0.0)
    };
    for t in &lv.floors { if inside(t) { println!("floor z {:.2}..{:.2}", t.iter().map(|v| v.z).fold(f32::MAX, f32::min), t.iter().map(|v| v.z).fold(f32::MIN, f32::max)); } }
    for (k, t) in lv.solid.tris().iter().enumerate() { if inside(t) { println!("solid {} z {:.2}..{:.2}", lv.names.get(lv.solid.tags[k] as usize).cloned().unwrap_or_default(), t.iter().map(|v| v.z).fold(f32::MAX, f32::min), t.iter().map(|v| v.z).fold(f32::MIN, f32::max)); } }
    for (s, bb) in &lv.shapes { if x >= bb.min.x && x <= bb.max.x && y >= bb.min.y && y <= bb.max.y { println!("shape {s} z {:.2}..{:.2}", bb.min.z, bb.max.z); } }
}
