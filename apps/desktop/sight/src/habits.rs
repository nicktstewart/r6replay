//! Habits and deaths, for the death review and the habit measures (docs/COACHING.md): what the player could see and
//! hear before they died, whether a teammate could trade them, walking with no cover, getting back to the site,
//! staying near the planter, and where an attacker first came inside.

use crate::geom::{v3, V3};
use crate::level::Level;
use crate::nav::Nav;
use crate::round::{angle, body, eye, time, view, Round};
use crate::space::{links, site};
use serde_json::{json, Value};

const STEP: f32 = 0.05;
/// on foot, in decimetres: near enough to trade a teammate, and to count as at the site or with the planter
const NEAR: u32 = 100;
const AT_SITE: u32 = 150;
/// seconds of footsteps looked back over, and how many steps make a sound to act on
const LISTEN: f32 = 6.0;
const STEPS: usize = 3;
/// heard through a floor or a wall whatever the way round
const THROUGH: f32 = 5.0;

fn r1(x: f32) -> f32 { (x * 10.0).round() / 10.0 }
fn flat(a: V3, b: V3) -> f32 { ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt() }

/// Degrees the crosshair of i is above (+) or below (-) the head of j at t.
pub fn high(r: &Round, i: usize, j: usize, t: f32) -> Option<f32> {
    let (a, b) = (r.tracks[i].at(t)?, r.tracks[j].at(t)?);
    let d = body(&b)[0].sub(eye(&a));
    Some(r1(a.pitch - d.z.atan2((d.x * d.x + d.y * d.y).sqrt()).to_degrees()))
}

/// The corner between i and j just before they came into sight: metres from i's eye and from j's to what hid them.
pub fn corner(level: &Level, r: &Round, i: usize, j: usize, seen: f32) -> Option<[f32; 2]> {
    let t = seen - STEP;
    if r.sees(level, i, j, t) { return None; }
    let (a, b) = (r.tracks[i].at(t)?, r.tracks[j].at(t)?);
    let (e, f) = (eye(&a), eye(&b));
    Some([r1(r.first_block(level, e, f, t)?), r1(r.first_block(level, f, e, t)?)])
}

/// Seconds before t from which i could probably hear the footsteps of j: from the first of at least three steps in
/// the last 6 s that carried to them, on foot round the walls or straight through one at close range. 0: not heard.
pub fn heard(nav: &Nav, r: &Round, i: usize, j: usize, t: f32) -> f32 {
    let Some(me) = r.tracks[i].at(t) else { return 0.0 };
    let field = nav.locate(me.p).map(|c| nav.field_with(c, 200, &[]));
    let mut got: Vec<f32> = Vec::new();
    for &(ts, reach) in r.steps[j].iter().filter(|s| s.0 >= t - LISTEN && s.0 <= t) {
        let (Some(a), Some(b)) = (r.tracks[i].at(ts), r.tracks[j].at(ts)) else { continue };
        let d = a.p.sub(b.p).len();
        let walk = match (&field, nav.locate(b.p)) { (Some(f), Some(c)) => f[c as usize] as f32 / 10.0, _ => f32::MAX };
        // the field starts where i stood at t: allow for what they moved since
        if d <= THROUGH.min(reach) || walk - flat(a.p, me.p) <= reach && d <= reach { got.push(ts); }
    }
    if got.len() < STEPS { 0.0 } else { r1(t - got[0]) }
}

/// Whether a teammate m could trade i, killed by k at t: `s` saw the killer then or in the second after from where
/// they stood, `n` within 10 m on foot, `w` a shot through soft walls away (within 15 m), else None.
fn could_trade(level: &Level, r: &Round, field: Option<&Vec<u32>>, nav: &Nav, m: usize, k: usize, t: f32) -> Option<char> {
    let (a, b) = (r.tracks[m].at(t)?, r.tracks[k].at(t)?);
    if [0.0, 0.5, 1.0].iter().any(|dt| r.sees(level, m, k, t + dt)) { return Some('s'); }
    if let (Some(f), Some(c)) = (field, nav.locate(a.p)) { if f[c as usize] <= NEAR { return Some('n'); } }
    if a.p.sub(b.p).len() <= 15.0 && r.shootable(level, eye(&a), body(&b)[1], t) { return Some('w'); }
    None
}

/// Peeked j again from the same spot and height: j was in i's sight in the 10 s before, went out of it for 0.3 s or
/// more while i moved, and came back into it with i within 1 m of where they were.
fn repeek(level: &Level, r: &Round, i: usize, j: usize, t: f32) -> bool {
    let sees = |x: f32| r.sees(level, i, j, x);
    let mut x = t;
    if !sees(x) { return false; }
    while x > t - 5.0 && sees(x) { x -= STEP; }
    let again = x + STEP;
    let mut gap = 0.0;
    while x > t - 10.0 && !sees(x) { x -= STEP; gap += STEP; }
    if gap < 0.3 || x <= t - 10.0 { return false; }
    let (Some(a), Some(b)) = (r.tracks[i].at(x), r.tracks[i].at(again)) else { return false };
    let moved = (0..=10).filter_map(|q| r.tracks[i].at(x + gap * q as f32 / 10.0)).map(|s| flat(s.p, b.p)).fold(0.0f32, f32::max);
    flat(a.p, b.p) <= 1.0 && (a.stance - b.stance).abs() < 0.5 && moved >= 0.3
}

pub fn habit_facts(level: &Level, nav: &Nav, r: &Round, d: &Value) -> Value {
    let n = r.tracks.len();
    let role = |k: &str| r.roles.iter().find(|(_, v)| v.as_str() == k).map(|(k, _)| *k);
    let (att, def) = (role("Attack"), role("Defense"));
    let end = r.tracks.iter().flat_map(|t| t.s.last().map(|s| s.t)).fold(0.0f32, f32::max).min(240.0);
    let links = links(nav, d);
    let site_f = site(r, d, def).and_then(|p| nav.locate(p).or_else(|| nav.locate(p.add(v3(0.0, 0.0, 0.6))))).map(|c| nav.field_with(c, 3000, &links));
    let site_walk = |p: V3| -> Option<u32> { Some(site_f.as_ref()?[nav.locate(p)? as usize]) };
    let plant = d["defuserActions"].as_array().and_then(|a| a.iter().find(|x| x["kind"].as_str() == Some("plant") && x["completed"].as_bool() == Some(true)).cloned());
    let plant_t = plant.as_ref().and_then(|p| time(&p["start"]));
    let planter = plant.as_ref().and_then(|p| r.index(p["username"].as_str().or(p["player"].as_str()).unwrap_or("")));

    // who killed whom: the kill feed's last kill of each player
    let mut killer: Vec<Option<usize>> = vec![None; n];
    for u in d["matchFeedback"].as_array().cloned().unwrap_or_default() {
        if u["type"]["name"].as_str().or(u["type"].as_str()) != Some("Kill") { continue; }
        if let (Some(k), Some(v)) = (r.index(u["username"].as_str().unwrap_or("")), r.index(u["target"].as_str().unwrap_or(""))) {
            if r.tracks[k].team != r.tracks[v].team { killer[v] = Some(k); }
        }
    }

    let mut deaths: Vec<Value> = vec![Value::Null; n];
    let mut mate_deaths = vec![0u32; n];
    let mut could: Vec<Vec<Value>> = vec![Vec::new(); n];
    for v in 0..n {
        let (Some(k), Some(td)) = (killer[v], r.tracks[v].death) else { continue };
        if td < 0.0 { continue; }
        let t = td - 0.05;
        let (Some(me), Some(him)) = (r.tracks[v].at(t), r.tracks[k].at(t)) else { continue };
        let open: Vec<_> = links.iter().copied().filter(|l| l.t <= t).collect();
        let field = nav.locate(me.p).map(|c| nav.field_with(c, 200, &open));
        let team = r.tracks[v].team;
        let mut best = '-';
        for m in 0..n {
            if m == v || r.tracks[m].team != team || !r.tracks[m].alive(t) { continue; }
            if best == '-' { best = 'x'; }
            mate_deaths[m] += 1;
            if let Some(c) = could_trade(level, r, field.as_ref(), nav, m, k, t) {
                could[m].push(json!([r.tracks[k].name, r1(td)]));
                if c == 's' || (c == 'n' && best != 's') || (c == 'w' && best == 'x') { best = c; }
            }
        }
        // when the killer came into sight
        let mut seen: Option<f32> = None;
        let mut x = t;
        while x > t - 3.0 {
            if r.sees(level, v, k, x) { seen = Some(x); } else if seen.is_some() { break; } else if x < t - 0.3 { break; }
            x -= STEP;
        }
        let ts = seen.unwrap_or(t);
        let look = match (r.tracks[v].at(ts), r.tracks[k].at(ts)) { (Some(a), Some(b)) => angle(view(&a), body(&b)[0].sub(eye(&a))), _ => 0.0 };
        let speed = r.tracks[k].at(t - 0.5).map(|p| flat(p.p, him.p) / 0.5).unwrap_or(0.0);
        deaths[v] = json!({
            "s": seen.map(|s| r1(t - s)),
            "lk": r1(look),
            "v": high(r, v, k, ts).unwrap_or(0.0),
            "hd": r.tracks[v].still(t - 1.5, t, 0.75),
            "ex": (0..n).filter(|&e| r.tracks[e].team != team && r.tracks[e].alive(t) && r.sees(level, e, v, t)).count(),
            "vis": r.shows(level, k, v, t),
            "km": speed > 1.5,
            "mt": best.to_string(),
            "hr": heard(nav, r, v, k, ts),
            "rp": repeek(level, r, v, k, t),
        });
    }

    // when the site needs its defenders: a minute left, or the plant beginning if that comes first
    let need = plant_t.map_or(120.0, |p| p.min(120.0));
    let mut out = Vec::new();
    for i in 0..n {
        let tr = &r.tracks[i];
        let foes: Vec<usize> = (0..n).filter(|&j| r.tracks[j].team != tr.team).collect();
        // moving inside with an enemy near, and with no cover within 1.5 m
        let (mut moving, mut bare, mut low) = (0.0f32, 0.0f32, 0.0f32);
        let mut entry: Option<(f32, V3)> = None;
        let mut t = 0.5f32;
        while t <= end && tr.alive(t) {
            if let (Some(a), Some(b)) = (tr.at(t - 0.5), tr.at(t)) {
                let inside = nav.locate(b.p).is_some_and(|c| nav.inside[c as usize]);
                if inside && entry.is_none() && Some(tr.team) == att { entry = Some((t, b.p)); }
                let v = flat(a.p, b.p) / 0.5;
                if inside && v > 0.8 && v < 7.0 && foes.iter().any(|&j| r.tracks[j].alive(t) && r.tracks[j].at(t).is_some_and(|q| q.p.sub(b.p).len() <= 20.0)) {
                    moving += 0.5;
                    let c = b.p.add(v3(0.0, 0.0, 0.9));
                    let covered = (0..12).any(|k| {
                        let y = (k as f32 * 30.0).to_radians();
                        r.first_block(level, c, c.add(v3(y.cos() * 1.5, y.sin() * 1.5, 0.0)), t).is_some()
                    });
                    if !covered { bare += 0.5; if b.stance < 0.5 { low += 0.5; } }
                }
            }
            t += 0.5;
        }
        // back at the site within 15 s of it being needed; holding an attacker up elsewhere is as good
        let back = if Some(tr.team) == def && need + 5.0 < end && tr.alive(need) && site_f.is_some() {
            let busy = tr.at(need).is_some_and(|a| foes.iter().any(|&j| r.tracks[j].alive(need) && r.tracks[j].at(need).is_some_and(|b| a.p.sub(b.p).len() <= 12.0) || r.sees(level, j, i, need)));
            let mut there = false;
            let mut t = need;
            while t <= (need + 15.0).min(end) && tr.alive(t) {
                if tr.at(t).and_then(|s| site_walk(s.p)).is_some_and(|w| w <= AT_SITE) { there = true; break; }
                t += 1.0;
            }
            if there { Some(true) } else if busy || !tr.alive(need + 5.0) { None } else { Some(false) }
        } else { None };
        let near_planter = match (plant_t, planter) {
            (Some(t), Some(p)) if p != i && Some(tr.team) == att && tr.alive(t) => {
                let f = r.tracks[p].at(t).and_then(|s| nav.locate(s.p)).map(|c| nav.field_with(c, AT_SITE + 10, &links));
                let walk = match (&f, tr.at(t).and_then(|s| nav.locate(s.p))) { (Some(f), Some(c)) => f[c as usize], _ => u32::MAX };
                Some(walk <= AT_SITE || r.sees(level, i, p, t))
            }
            _ => None,
        };
        out.push(json!({
            "u": tr.name,
            "death": deaths[i],
            "mateDeaths": mate_deaths[i],
            "could": could[i],
            "moving": moving, "bare": bare, "bareLow": low,
            "back": back, "planter": near_planter,
            "entry": entry.map(|(t, p)| json!({ "t": r1(t), "at": [r1(p.x), r1(p.y), r1(p.z)] })),
        }));
    }
    Value::Array(out)
}
