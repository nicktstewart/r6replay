// Which faces the floor plan cuts near a spot: cargo run --release --example probe -- <level.glb> <z> <x> <y>
use r6_sight::{level, plan};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let lv = level::load(std::path::Path::new(&a[1])).unwrap();
    let (z, x, y): (f32, f32, f32) = (a[2].parse().unwrap(), a[3].parse().unwrap(), a[4].parse().unwrap());
    let tris = lv.solid.tris();
    for (k, t) in tris.iter().enumerate() {
        if let Some((p, q)) = plan::cut(t, z) {
            let (dx, dy) = (q.0 - p.0, q.1 - p.1);
            let l2 = dx * dx + dy * dy;
            let s = if l2 > 0.0 { (((x - p.0) * dx + (y - p.1) * dy) / l2).clamp(0.0, 1.0) } else { 0.0 };
            let d = ((p.0 + s * dx - x).powi(2) + (p.1 + s * dy - y).powi(2)).sqrt();
            if d < 0.3 {
                let name = lv.names.get(lv.solid.tags[k] as usize).cloned().unwrap_or_default();
                println!("{name} seg {:.2} tri {:?}", l2.sqrt(), t.iter().map(|v| (v.x, v.y, v.z)).collect::<Vec<_>>());
            }
        }
    }
}
