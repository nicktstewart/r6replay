//! Space over a round, every 2 s of the action phase, from walking distances on the nav grid and line of sight.
//!
//! **Who is busy with whom.** Each living player, at each step, is "on" the nearest enemy by walking distance within
//! 15 m, or else an enemy who can see them or whom they can see (the nearest of those). The enemy gets those seconds
//! as **held**: enemy-seconds spent on them. A roaming defender the attackers have to clear or hunt collects held
//! seconds away from the site; a defender hiding while the team fights collects none.
//!
//! Per player, while alive in the action phase:
//! - `alive`, `off` (seconds more than 20 m walk from the site), `held` and `heldOff` (enemy-seconds, all and while
//!   off site), `contact` (seconds with any enemy on them);
//! - `out` (seconds with no enemy within 30 m walk and none in sight either way) and `lost` (teammates who died
//!   while the player was out of the fight and more than 20 m away from them);
//! - `away` (seconds more than 15 m walk from every living teammate), `own` (the mean share of the roofed building
//!   nearest to them by walk);
//! - `diedOff` (the time they died, if off site), `killsOff` (fights won while off site), `pulled` (enemies who were
//!   on them at some point while they were off site).
//!
//! The site is where the defuser was planted, else the reinforcement nearest the middle of the defenders'
//! reinforcements, else the middle of the defenders at the start of the action phase.
//!
//! Round level: `reach`, the first time an attacker was within 10 m walk of the site; `share`, per step `[t, attackers' share of the roofed building, attackers alive, defenders alive]`.

use crate::geom::{v3, V3};
use crate::level::Level;
use crate::nav::{Link, Nav};
use crate::round::{time, Round};
use serde_json::{json, Value};

const DT: f32 = 2.0;
const LIMIT: u32 = 800; // dm
const CONTACT: u32 = 150;
const OUT: u32 = 300;
const AWAY: u32 = 150;
const OFF: u32 = 200;
/// an attacker this close to the site (walk) has reached it
const REACH: u32 = 100;

fn median(mut v: Vec<f32>) -> f32 {
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    if v.is_empty() { 0.0 } else { v[v.len() / 2] }
}

pub(crate) fn site(r: &Round, d: &Value, def_team: Option<i64>) -> Option<V3> {
    let p3 = |p: &Value| Some(v3(p["x"].as_f64()? as f32, p["y"].as_f64()? as f32, p["z"].as_f64()? as f32));
    for a in d["defuserActions"].as_array().cloned().unwrap_or_default() {
        if a["kind"].as_str() == Some("plant") && a["completed"].as_bool() == Some(true) {
            if let Some(p) = p3(&a["position"]) { return Some(p); }
        }
    }
    let walls: Vec<V3> = d["entities"].as_array().cloned().unwrap_or_default().iter()
        .filter(|e| e["type"].as_str() == Some("reinforcement"))
        .filter_map(|e| p3(&e["position"]))
        .collect();
    if walls.len() >= 3 {
        let m = v3(median(walls.iter().map(|p| p.x).collect()), median(walls.iter().map(|p| p.y).collect()), median(walls.iter().map(|p| p.z).collect()));
        // a reinforcement's position is the panel's middle, about 1.2 m over the floor
        return walls.iter().min_by(|a, b| a.sub(m).len().partial_cmp(&b.sub(m).len()).unwrap()).map(|p| p.sub(v3(0.0, 0.0, 1.2)));
    }
    let pts: Vec<V3> = r.tracks.iter().filter(|t| Some(t.team) == def_team).filter_map(|t| t.at(0.0).map(|s| s.p)).collect();
    if pts.is_empty() { return None; }
    Some(v3(median(pts.iter().map(|p| p.x).collect()), median(pts.iter().map(|p| p.y).collect()), median(pts.iter().map(|p| p.z).collect())))
}

/// The round's holes a player can pass, as links in the grid: wall holes a body fits through (r6-dissect's
/// `geometry.class` walkable, crouchWalkable or vaultable) or that players walked or vaulted through (`class` rotate,
/// vaultRotate), both ways; opened hatches, as a drop from the floor above to the one below.
pub fn links(nav: &Nav, d: &Value) -> Vec<Link> {
    let p3 = |p: &Value| v3(p["x"].as_f64().unwrap_or(0.0) as f32, p["y"].as_f64().unwrap_or(0.0) as f32, p["z"].as_f64().unwrap_or(0.0) as f32);
    let mut out = Vec::new();
    for h in d["holes"].as_array().cloned().unwrap_or_default() {
        let Some(t) = time(&h["opened"]) else { continue };
        let o = p3(&h["origin"]);
        let geo = h["geometry"]["class"].as_str().unwrap_or("");
        let used = h["class"].as_str().unwrap_or("");
        match h["surface"].as_str() {
            Some("wall") => {
                let walk = matches!(geo, "walkable" | "crouchWalkable") || used == "rotate";
                let vault = geo == "vaultable" || used == "vaultRotate";
                if !walk && !vault { continue; }
                let n = p3(&h["normal"]);
                let n = v3(n.x, n.y, 0.0).norm();
                let (Some(a), Some(b)) = (nav.cell_under(o.add(n.mul(0.8)), 2.5), nav.cell_under(o.sub(n.mul(0.8)), 2.5)) else { continue };
                if a == b || (nav.cells[a as usize].z - nav.cells[b as usize].z).abs() > 1.4 { continue; }
                out.push(Link { t, a, b, cost: if walk { 20 } else { 30 }, both: true });
            }
            Some("floor") | Some("ceiling") if geo == "hatchOpen" => {
                let (Some(a), Some(b)) = (nav.cell_under(o.add(v3(0.0, 0.0, 0.3)), 0.8), nav.cell_under(o.sub(v3(0.0, 0.0, 0.6)), 7.0)) else { continue };
                if a != b { out.push(Link { t, a, b, cost: 30, both: false }); }
            }
            _ => {}
        }
    }
    out
}

pub fn space_facts(level: &Level, nav: &Nav, r: &Round, d: &Value) -> Value {
    let n = r.tracks.len();
    let role = |k: &str| r.roles.iter().find(|(_, v)| v.as_str() == k).map(|(k, _)| *k);
    let (att, def) = (role("Attack"), role("Defense"));
    let end = r.tracks.iter().flat_map(|t| t.s.last().map(|s| s.t)).fold(0.0f32, f32::max).min(240.0);
    let site_p = site(r, d, def);
    let links = links(nav, d);
    // the site's distances: with the holes open by the middle of the round, a fair middle for a fixed field
    let mid: Vec<Link> = links.iter().copied().filter(|l| l.t <= 60.0).collect();
    let site_f = site_p.and_then(|p| nav.locate(p).or_else(|| nav.locate(p.add(v3(0.0, 0.0, 0.6))))).map(|c| nav.field_with(c, 3000, &mid));
    let off_at = |p: V3| -> Option<bool> {
        let f = site_f.as_ref()?;
        let c = nav.locate(p)?;
        Some(f[c as usize] > OFF)
    };

    #[derive(Default, Clone)]
    struct P { alive: f32, off: f32, held: f32, held_off: f32, contact: f32, out: f32, lost: u32, away: f32, own: f32, steps: u32, pulled: Vec<usize> }
    let mut ps = vec![P::default(); n];
    let mut share = Vec::new();
    let deaths: Vec<(usize, f32)> = (0..n).filter_map(|i| r.tracks[i].death.map(|t| (i, t))).collect();
    let mut reach: Option<f32> = None;
    // the last field of each player, by (cell, links open): a player who has not moved keeps it
    let mut last: Vec<Option<(u32, usize, Vec<u32>)>> = vec![None; n];
    let mut t = 0.0f32;
    while t <= end {
        let alive: Vec<usize> = (0..n).filter(|&i| r.tracks[i].alive(t)).collect();
        if alive.is_empty() { break; }
        let open: Vec<Link> = links.iter().copied().filter(|l| l.t <= t).collect();
        let mut fields: Vec<Option<Vec<u32>>> = vec![None; n];
        let mut cell: Vec<Option<u32>> = vec![None; n];
        let mut off: Vec<bool> = vec![false; n];
        for &i in &alive {
            if let Some(s) = r.tracks[i].at(t) {
                cell[i] = nav.locate(s.p);
                off[i] = off_at(s.p).unwrap_or(false);
                if let Some(c) = cell[i] {
                    let f = match last[i].take() {
                        Some((lc, lo, f)) if lc == c && lo == open.len() => f,
                        _ => nav.field_with(c, LIMIT, &open),
                    };
                    last[i] = Some((c, open.len(), f.clone()));
                    fields[i] = Some(f);
                }
            }
        }
        if reach.is_none() {
            if let Some(f) = &site_f {
                if alive.iter().any(|&i| Some(r.tracks[i].team) == att && cell[i].is_some_and(|c| f[c as usize] <= REACH)) { reach = Some(t); }
            }
        }
        let walk = |i: usize, j: usize| -> u32 { match (cell[j], &fields[i]) { (Some(c), Some(f)) => f[c as usize], _ => u32::MAX } };
        // map control over the roofed building
        let (mut a_cells, mut all_cells) = (0u32, 0u32);
        let mut own = vec![0u32; n];
        for c in 0..nav.cells.len() {
            if !nav.inside[c] { continue; }
            let mut best = (u32::MAX, usize::MAX);
            for &i in &alive {
                if let Some(f) = &fields[i] { if f[c] < best.0 { best = (f[c], i); } }
            }
            if best.1 == usize::MAX { continue; }
            all_cells += 1;
            own[best.1] += 1;
            if Some(r.tracks[best.1].team) == att { a_cells += 1; }
        }
        let na = alive.iter().filter(|&&i| Some(r.tracks[i].team) == att).count();
        share.push(json!([t, if all_cells > 0 { (a_cells as f32 / all_cells as f32 * 1000.0).round() / 1000.0 } else { -1.0 }, na, alive.len() - na]));
        // sight between living enemies beyond contact range, either way
        let mut sight = vec![vec![false; n]; n];
        for &i in &alive {
            for &j in &alive {
                if i < j && r.tracks[i].team != r.tracks[j].team && walk(i, j) > CONTACT {
                    let s = r.sees(level, i, j, t) || r.sees(level, j, i, t);
                    sight[i][j] = s;
                    sight[j][i] = s;
                }
            }
        }
        // who each player is on
        let mut on_me = vec![0u32; n];
        let mut on_whom: Vec<Option<usize>> = vec![None; n];
        let mut in_fight = vec![false; n];
        for &j in &alive {
            let mut best: Option<(u32, usize)> = None;
            for &k in &alive {
                if r.tracks[k].team == r.tracks[j].team { continue; }
                let w = walk(j, k);
                if w <= OUT || sight[j][k] { in_fight[j] = true; }
                let score = if w <= CONTACT { w } else if sight[j][k] { CONTACT + w.min(5000) } else { continue };
                if best.is_none_or(|b| score < b.0) { best = Some((score, k)); }
            }
            if let Some((_, k)) = best { on_me[k] += 1; on_whom[j] = Some(k); }
        }
        for &i in &alive {
            let mates: Vec<usize> = alive.iter().copied().filter(|&j| j != i && r.tracks[j].team == r.tracks[i].team).collect();
            let alone = !mates.is_empty() && mates.iter().all(|&j| walk(i, j) > AWAY);
            let p = &mut ps[i];
            p.steps += 1;
            p.alive += DT;
            if off[i] { p.off += DT; }
            p.held += on_me[i] as f32 * DT;
            if off[i] {
                p.held_off += on_me[i] as f32 * DT;
                for j in 0..n { if on_whom[j] == Some(i) && !p.pulled.contains(&j) { p.pulled.push(j); } }
            }
            if on_me[i] > 0 { p.contact += DT; }
            if !in_fight[i] {
                p.out += DT;
                for &(m, td) in &deaths {
                    if m == i || r.tracks[m].team != r.tracks[i].team || td < t || td >= t + DT { continue; }
                    let at = r.tracks[m].s.iter().rev().find(|s| s.t <= td).and_then(|s| nav.locate(s.p));
                    let far = match (at, &fields[i]) { (Some(c), Some(f)) => f[c as usize] > 200, _ => true };
                    if far { p.lost += 1; }
                }
            }
            if alone { p.away += DT; }
            if all_cells > 0 { p.own += own[i] as f32 / all_cells as f32; }
        }
        t += DT;
    }
    // fights won off site
    let mut kills_off = vec![0u32; n];
    for du in d["duels"].as_array().cloned().unwrap_or_default() {
        let Some(t) = time(&du["start"]) else { continue };
        for s in du["sides"].as_array().cloned().unwrap_or_default() {
            if s["result"].as_str() != Some("won") { continue; }
            let Some(i) = r.index(s["username"].as_str().unwrap_or("")) else { continue };
            if r.tracks[i].at(t).and_then(|x| off_at(x.p)).unwrap_or(false) { kills_off[i] += 1; }
        }
    }
    let r1 = |x: f32| (x * 10.0).round() / 10.0;
    let players: Vec<Value> = (0..n).map(|i| {
        let p = &ps[i];
        let tr = &r.tracks[i];
        let died_off = tr.death.filter(|&td| td >= 0.0).filter(|&td| tr.s.iter().rev().find(|s| s.t <= td).and_then(|s| off_at(s.p)).unwrap_or(false));
        json!({
            "u": tr.name,
            "alive": r1(p.alive), "off": r1(p.off), "held": r1(p.held), "heldOff": r1(p.held_off), "contact": r1(p.contact),
            "out": r1(p.out), "lost": p.lost, "away": r1(p.away),
            "own": if p.steps > 0 { (p.own / p.steps as f32 * 1000.0).round() / 1000.0 } else { 0.0 },
            "diedOff": died_off.map(r1), "killsOff": kills_off[i], "pulled": p.pulled.len(),
        })
    }).collect();
    json!({
        "step": DT,
        "site": site_p.map(|p| [r1(p.x), r1(p.y), r1(p.z)]),
        "reach": reach,
        "links": links.len(),
        "share": share,
        "players": players,
    })
}
