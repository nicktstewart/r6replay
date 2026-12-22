//! Sight facts for each side of each fight (a duel with a hit or a kill): when the enemy came into sight, where the
//! player was looking then, whether they were holding still, how many enemies could see them, and which teammates
//! could see the enemy (cover, and a crossfire when their line differs from the player's by 40° or more).
//!
//! And for every duel side that fired, how its first shot opened (`open`): `p` pre-fire (before the enemy came into
//! sight, which they did within 1 s), `c` committed (within `COMMIT` s of them coming into sight: faster than a
//! reaction, so aimed there before), `r` reactive, `w` no sight (through a wall or at a spot: not in sight within 1 s
//! either side). `dt`: seconds from coming into sight to the shot (negative for a pre-fire). `inf`: the player had
//! information first: saw that enemy in the 5 s before, a teammate had them in sight in the 2 s before the shot, or
//! the enemy had already fired at the player.

use crate::habits::{corner, heard, high};
use crate::level::Level;
use crate::nav::Nav;
use crate::round::{angle, body, eye, view, Round};
use serde_json::{json, Value};

const STEP: f32 = 0.05;
const BACK: f32 = 3.0;
const AHEAD: f32 = 1.0;
const CROSS: f32 = 40.0;
/** Under a human reaction (about 0.25 s; 0.15 s leaves room for the replay's sampling). */
const COMMIT: f32 = 0.15;
const RECENT: f32 = 5.0;
const MATES: f32 = 2.0;

fn bearing(a: crate::geom::V3, b: crate::geom::V3) -> f32 { (b.y - a.y).atan2(b.x - a.x).to_degrees() }
fn adiff(a: f32, b: f32) -> f32 { ((a - b + 540.0) % 360.0 - 180.0).abs() }

pub fn duel_facts(level: &Level, nav: &Nav, r: &Round, d: &Value) -> Vec<Value> {
    let mut out = Vec::new();
    for (k, du) in d["duels"].as_array().cloned().unwrap_or_default().iter().enumerate() {
        let sides = du["sides"].as_array().cloned().unwrap_or_default();
        if sides.len() != 2 { continue; }
        let engaged = sides.iter().any(|s| s["hits"].as_i64().unwrap_or(0) > 0 || matches!(s["result"].as_str(), Some("won") | Some("lost")));
        let fired = sides.iter().any(|s| s["firstShot"].as_f64().is_some());
        if !engaged && !fired { continue; }
        let Some(t0) = du["start"]["time"].as_f64().map(|x| x as f32) else { continue };
        let start = t0;
        // a duel opened by a kill starts when one of them is already dead: look just before the first death
        let ids: Vec<Option<usize>> = sides.iter().map(|s| r.index(s["username"].as_str().unwrap_or(""))).collect();
        let first_death = ids.iter().flatten().filter_map(|&i| r.tracks[i].death).fold(f32::MAX, f32::min);
        let t0 = if first_death <= t0 + 0.05 { first_death - 0.1 } else { t0 };
        let mut rows = Vec::new();
        for (me, en) in [(0usize, 1usize), (1, 0)] {
            let (Some(i), Some(j)) = (r.index(sides[me]["username"].as_str().unwrap_or("")), r.index(sides[en]["username"].as_str().unwrap_or(""))) else { rows.push(Value::Null); continue };
            // the shot, kept before the first death (a duel opened by a kill)
            let at = |f: f64| (start + f as f32).min(first_death - 0.1);
            let open = sides[me]["firstShot"].as_f64().map(|f| opening(level, r, i, j, at(f), sides[en]["firstShot"].as_f64().map(at)));
            if !engaged {
                rows.push(json!({ "open": open }));
                continue;
            }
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
                "high": high(r, i, j, ts),
                "vis": r.shows(level, j, i, t0),
                "corner": seen.and_then(|s| corner(level, r, i, j, s)),
                "heard": heard(nav, r, i, j, ts),
                "open": open,
            }));
        }
        out.push(json!({ "i": k, "sides": rows }));
    }
    out
}

/** How player i's first shot at j (at `ts`) opened; `theirs`: when j first fired at i, if they did. */
fn opening(level: &Level, r: &Round, i: usize, j: usize, ts: f32, theirs: Option<f32>) -> Value {
    let sees = |t: f32| r.sees(level, i, j, t);
    // when j came into sight: back from the shot while in sight; out of sight at the shot (sight flickers between
    // samples), the last time in the second before, then back to where that run began; else forward up to 1 s
    let back_from = |mut t: f32| { while t - STEP >= ts - BACK && sees(t - STEP) { t -= STEP; } t };
    let mut before = None;
    if !sees(ts) {
        let mut t = ts - STEP;
        while t >= ts - AHEAD {
            if sees(t) { before = Some(back_from(t)); break; }
            t -= STEP;
        }
    }
    let seen = if sees(ts) {
        Some(back_from(ts))
    } else if before.is_some() {
        before
    } else {
        let mut t = ts + STEP;
        let mut hit = None;
        while t <= ts + AHEAD {
            if sees(t) { hit = Some(t); break; }
            t += STEP;
        }
        hit
    };
    let kind = match seen {
        None => "w",
        Some(s) if s > ts => "p",
        Some(s) if ts - s < COMMIT => "c",
        Some(_) => "r",
    };
    let from = seen.unwrap_or(ts).min(ts);
    // information first: j in sight a little earlier, a teammate on j, or j already shooting at i
    let mut info = theirs.is_some_and(|t| t < ts - 0.05);
    let mut t = from - 0.3;
    while !info && t >= from - RECENT {
        info = sees(t);
        t -= 0.1;
    }
    let team = r.tracks[i].team;
    let mut t = ts - MATES;
    while !info && t <= ts {
        info = (0..r.tracks.len()).any(|m| m != i && r.tracks[m].team == team && r.tracks[m].alive(t) && r.sees(level, m, j, t));
        t += 0.25;
    }
    json!({
        "k": kind,
        "dt": seen.map(|s| ((ts - s) * 100.0).round() / 100.0),
        "inf": info,
    })
}
