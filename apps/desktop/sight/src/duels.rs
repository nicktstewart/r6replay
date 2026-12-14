//! Sight facts for each side of each fight (a duel with a hit or a kill): when the enemy came into sight, where the
//! player was looking then, whether they were holding still, how many enemies could see them, and which teammates
//! could see the enemy (cover, and a crossfire when their line differs from the player's by 40° or more).

use crate::level::Level;
use crate::round::{angle, body, eye, view, Round};
use serde_json::{json, Value};

const STEP: f32 = 0.05;
const BACK: f32 = 3.0;
const AHEAD: f32 = 1.0;
const CROSS: f32 = 40.0;

fn bearing(a: crate::geom::V3, b: crate::geom::V3) -> f32 { (b.y - a.y).atan2(b.x - a.x).to_degrees() }
fn adiff(a: f32, b: f32) -> f32 { ((a - b + 540.0) % 360.0 - 180.0).abs() }

pub fn duel_facts(level: &Level, r: &Round, d: &Value) -> Vec<Value> {
    let mut out = Vec::new();
    for (k, du) in d["duels"].as_array().cloned().unwrap_or_default().iter().enumerate() {
        let sides = du["sides"].as_array().cloned().unwrap_or_default();
        if sides.len() != 2 { continue; }
        let engaged = sides.iter().any(|s| s["hits"].as_i64().unwrap_or(0) > 0 || matches!(s["result"].as_str(), Some("won") | Some("lost")));
        if !engaged { continue; }
        let Some(t0) = du["start"]["time"].as_f64().map(|x| x as f32) else { continue };
        // a duel opened by a kill starts when one of them is already dead: look just before the first death
        let ids: Vec<Option<usize>> = sides.iter().map(|s| r.index(s["username"].as_str().unwrap_or(""))).collect();
        let first_death = ids.iter().flatten().filter_map(|&i| r.tracks[i].death).fold(f32::MAX, f32::min);
        let t0 = if first_death <= t0 + 0.05 { first_death - 0.1 } else { t0 };
        let mut rows = Vec::new();
        for (me, en) in [(0usize, 1usize), (1, 0)] {
            let (Some(i), Some(j)) = (r.index(sides[me]["username"].as_str().unwrap_or("")), r.index(sides[en]["username"].as_str().unwrap_or(""))) else { rows.push(Value::Null); continue };
            // first sight: back from the start while the enemy stays in sight, else forward up to 1 s
            let mut seen: Option<f32> = None;
            if r.sees(level, i, j, t0) {
                let mut t = t0;
                while t - STEP >= t0 - BACK && r.sees(level, i, j, t - STEP) { t -= STEP; }
                seen = Some(t);
            } else {
                let mut t = t0 + STEP;
                while t <= t0 + AHEAD {
                    if r.sees(level, i, j, t) { seen = Some(t); break; }
                    t += STEP;
                }
            }
            let ts = seen.unwrap_or(t0);
            let (a, b) = (r.tracks[i].at(ts), r.tracks[j].at(ts));
            let look = match (a, b) { (Some(a), Some(b)) => Some(angle(view(&a), body(&b)[0].sub(eye(&a)))), _ => None };
            let held = r.tracks[i].still(ts - 1.5, ts, 0.75);
            // enemies with the player in sight at the start
            let team = r.tracks[i].team;
            let exposed = (0..r.tracks.len()).filter(|&e| r.tracks[e].team != team && r.tracks[e].alive(t0) && r.sees(level, e, i, t0)).count();
            // teammates with the enemy in sight at the start
            let (mut cover, mut cross) = (0, 0);
            if let (Some(pa), Some(pb)) = (r.tracks[i].at(t0), r.tracks[j].at(t0)) {
                for m in 0..r.tracks.len() {
                    if m == i || r.tracks[m].team != team || !r.tracks[m].alive(t0) { continue; }
                    if !r.sees(level, m, j, t0) { continue; }
                    cover += 1;
                    let pm = r.tracks[m].at(t0).unwrap();
                    if adiff(bearing(pa.p, pb.p), bearing(pm.p, pb.p)) >= CROSS { cross += 1; }
                }
            }
            rows.push(json!({
                "seen": seen.map(|s| ((t0 - s) * 100.0).round() / 100.0),
                "look": look.map(|x| (x * 10.0).round() / 10.0),
                "held": held,
                "exposed": exposed,
                "cover": cover,
                "cross": cross,
            }));
        }
        out.push(json!({ "i": k, "sides": rows }));
    }
    out
}
