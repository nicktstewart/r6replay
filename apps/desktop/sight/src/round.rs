//! One round's export (`r6-dissect -m` JSON) as the sight checks need it: player tracks, deaths, and everything
//! that opens or closes a sightline over time (holes, cuts, collapsed objects, barricades).

use crate::geom::{v3, Aabb, V3};
use crate::level::Level;
use serde_json::Value;
use std::collections::HashMap;

fn f(v: &Value) -> f32 { v.as_f64().unwrap_or(0.0) as f32 }
fn pos(v: &Value) -> V3 { v3(f(&v["x"]), f(&v["y"]), f(&v["z"])) }
/// A replay time (seconds from the start of the action phase; negative in prep).
pub fn time(v: &Value) -> Option<f32> { v["time"].as_f64().map(|x| x as f32) }

#[derive(Clone, Copy)]
pub struct Sample {
    pub t: f32,
    pub p: V3,
    pub yaw: f32,
    pub pitch: f32,
    pub stance: f32,
}

/// A player's samples. The replay writes one only when something changes, so a still player has none: the last
/// sample holds until the next.
pub struct Track {
    pub name: String,
    pub team: i64,
    pub s: Vec<Sample>,
    pub death: Option<f32>,
    /// lean changes (time, -1 left / 0 / 1 right)
    pub lean: Vec<(f32, i8)>,
}

impl Track {
    pub fn at(&self, t: f32) -> Option<Sample> {
        if self.death.is_some_and(|d| t > d) { return None; }
        let i = self.s.partition_point(|x| x.t <= t);
        if i > 0 { return Some(self.s[i - 1]); }
        self.s.first().filter(|x| x.t - t < 0.4).copied()
    }
    pub fn lean_at(&self, t: f32) -> i8 {
        let i = self.lean.partition_point(|x| x.0 <= t);
        if i > 0 { self.lean[i - 1].1 } else { 0 }
    }
    pub fn alive(&self, t: f32) -> bool { self.death.is_none_or(|d| t <= d) && !self.s.is_empty() && self.s[0].t <= t + 0.4 }
    /// Moved less than `r` metres (horizontally) from a to b.
    pub fn still(&self, a: f32, b: f32, r: f32) -> bool {
        let Some(end) = self.at(b) else { return false };
        let Some(start) = self.at(a) else { return false };
        let i = self.s.partition_point(|x| x.t < a);
        let j = self.s.partition_point(|x| x.t <= b);
        std::iter::once(start).chain(self.s[i..j].iter().copied()).all(|x| ((x.p.x - end.p.x).powi(2) + (x.p.y - end.p.y).powi(2)).sqrt() <= r)
    }
}

/// Eye height over the feet by stance (1 standing, 0 crouched, -1 prone), as r6-dissect's duels use it.
pub fn eye_h(stance: f32) -> f32 { let s = stance.clamp(-1.0, 1.0); if s >= 0.0 { 1.1 + 0.5 * s } else { 1.1 + 0.75 * s } }
pub fn eye(s: &Sample) -> V3 { s.p.add(v3(0.0, 0.0, eye_h(s.stance))) }
/// Points on the body that count as seen, as in r6-dissect's duels: the eye, 0.3 m above the feet, and half way.
pub fn body(s: &Sample) -> [V3; 3] {
    let e = eye_h(s.stance);
    [s.p.add(v3(0.0, 0.0, e)), s.p.add(v3(0.0, 0.0, (e + 0.3) / 2.0)), s.p.add(v3(0.0, 0.0, 0.3))]
}
/// Where the eye can be: the sample's eye, the same 0.15 m to each side (positions are sampled, bodies have width),
/// and when leaning, 0.4 m to the lean's side and 0.1 m lower. Lean +1 is to the right of the view: on fights with
/// a hit whose straight line is blocked, the eye moved that way clears it 121 times, the other way 18 (2026-12-13).
pub fn eyes(s: &Sample, lean: i8) -> Vec<V3> {
    let e = eye(s);
    let y = s.yaw.to_radians();
    let right = v3(y.sin(), -y.cos(), 0.0);
    let mut v = vec![e, e.add(right.mul(0.15)), e.sub(right.mul(0.15))];
    if lean != 0 { v.push(e.add(right.mul(0.4 * lean as f32)).sub(v3(0.0, 0.0, 0.1))); }
    v
}
/// Unit view direction from heading and pitch (degrees; heading as atan2(dy, dx)).
pub fn view(s: &Sample) -> V3 {
    let (y, p) = (s.yaw.to_radians(), s.pitch.to_radians());
    v3(y.cos() * p.cos(), y.sin() * p.cos(), p.sin())
}
pub fn angle(a: V3, b: V3) -> f32 { (a.norm().dot(b.norm())).clamp(-1.0, 1.0).acos().to_degrees() }

/// Something on a panel that opens it from a time: a hole's discs (in the hole's plane) or a cut's reach.
enum Opening {
    Discs { t: f32, o: V3, n: V3, u: V3, v: V3, discs: Vec<[f32; 3]>, rect: Option<(f32, f32)> },
    Ball { t: f32, c: V3, r: f32 },
    /// a hard breach: a square with rounded corners on its axes, as the viewer draws it (cuts.ts)
    Breach { t: f32, o: V3, n: V3, u: V3, v: V3, h: (f32, f32) },
    All { t: f32 },
}

/// how far a hard breach opens past its input (cuts.ts)
const BREACH_EDGE: f32 = 0.03;

struct Barricade {
    from: f32,
    to: f32,
    /// centre, half sizes along its own axes, and the axes (across, up, through)
    c: V3,
    h: V3,
    ax: [V3; 3],
    /// planks across, and each plank that broke (row * across + place) with when
    width: f32,
    gone: HashMap<usize, f32>,
}

/// Barricades break plank by plank, as in the viewer (props.ts, `breakPlanks`, which says how this was measured): rows of
/// 14.45 cm from 1.25 cm under the top, and where a row's planks end across a barricade `w` metres wide.
const ROW: f32 = 0.1445;
const ROW_TOP: f32 = 0.0125;
fn plank_edges(w: f32, row: usize) -> &'static [f32] {
    if w < 1.3 { &[-0.45, -0.19, 0.18, 0.45] }
    else if w < 1.8 { if row >= 13 { &[-0.57, -0.08, 0.145, 0.56] } else if row == 12 { &[-0.57, -0.11, 0.16, 0.57] } else { &[-0.54, -0.18, 0.19, 0.55] } }
    else if w < 2.4 { &[-0.94, -0.56, -0.18, 0.2, 0.59, 0.94] } else { &[-1.13, -0.71, -0.24, 0.24, 0.71, 1.13] }
}
fn plank_row(y: f32) -> usize { ((-y - ROW_TOP) / ROW).max(0.0) as usize }
fn plank_col(edges: &[f32], x: f32) -> usize { edges.iter().filter(|&&e| x > e).count() }

/// One hit on a barricade: x across, y up from its top edge. `plank`: the replay's id of the plank a bullet hit;
/// `reach`: half sizes of what a knife or a blast breaks at once; `strong`: one bullet takes the plank.
struct BoardHit { t: f32, x: f32, y: f32, plank: Option<u64>, strong: bool, reach: Option<(f32, f32)> }

/// Bullets in the air as a plank goes still name it.
const LATE: f32 = 0.15;

/// When each plank goes: with its second bullet, its first strong one, or the knife or blast that reaches it. Stubs at the
/// posts stay up. A plank hit again well after that was still up: it goes then.
fn break_planks(mut hits: Vec<BoardHit>, w: f32) -> HashMap<usize, f32> {
    let n = plank_edges(w, 0).len() + 1;
    let stub = |p: usize| p % n == 0 || p % n == n - 1;
    let at = |x: f32, y: f32| { let r = plank_row(y); r * n + plank_col(plank_edges(w, r), x) };
    let (mut gone, mut once): (HashMap<usize, f32>, _) = (HashMap::new(), std::collections::HashSet::new());
    hits.sort_by(|a, b| a.t.total_cmp(&b.t));
    // a plank's place: the middle of the hits that name it
    let mut place: HashMap<u64, (f32, f32, f32)> = HashMap::new();
    for h in hits.iter().filter(|h| h.reach.is_none()) {
        if let Some(id) = h.plank { let m = place.entry(id).or_default(); *m = (m.0 + h.x, m.1 + h.y, m.2 + 1.0); }
    }
    for h in hits {
        if let Some((rx, ry)) = h.reach {
            for r in plank_row(h.y + ry)..=plank_row(h.y - ry) {
                let e = plank_edges(w, r);
                for c in plank_col(e, h.x - rx)..=plank_col(e, h.x + rx) {
                    if !stub(r * n + c) { gone.entry(r * n + c).or_insert(h.t); }
                }
            }
            continue;
        }
        if matches!(h.plank, Some(1 | 2)) { continue; } // single doors' posts, whole
        let p = match h.plank.and_then(|id| place.get(&id)) { Some(m) => at(m.0 / m.2, m.1 / m.2), None => at(h.x, h.y) };
        if stub(p) { continue; }
        if let Some(&went) = gone.get(&p) {
            if h.t - went < LATE { continue; }
            gone.remove(&p);
        }
        let key = match h.plank { Some(id) => (0, id), None => (1, p as u64) };
        if h.strong || !once.insert(key) { gone.insert(p, h.t); }
    }
    gone
}

impl Barricade {
    /// Whether it stands between a and b at t: a line through a plank that is gone passes.
    fn blocks(&self, a: V3, b: V3, t: f32) -> bool {
        if t < self.from || t > self.to { return false; }
        let (d, la) = (b.sub(a), a.sub(self.c));
        let lo = v3(la.dot(self.ax[0]), la.dot(self.ax[1]), la.dot(self.ax[2]));
        let ld = v3(d.dot(self.ax[0]), d.dot(self.ax[1]), d.dot(self.ax[2]));
        let bb = Aabb { min: self.h.mul(-1.0), max: self.h };
        let Some((t0, t1)) = bb.segment(lo, v3(1.0 / ld.x, 1.0 / ld.y, 1.0 / ld.z), 1.0) else { return false };
        if t0 <= 1e-3 || t1 >= 1.0 - 1e-3 { return false; }
        let at = lo.add(ld.mul((t0 + t1) / 2.0));
        // An eye's place is a guess to some 25 cm, so a gap this close is looked through. Of 541 sides with a hit, 91 %
        // see their enemy then; opening the whole barricade after 3 hits gave 92 %, but most of the difference is fights
        // that began through whole boards, which broke within the next second (2026-12-22).
        let near = 0.25;
        let y = at.y - self.h.y;
        !(plank_row(y + near)..=plank_row(y - near)).any(|r| {
            let e = plank_edges(self.width, r);
            (plank_col(e, at.x - near)..=plank_col(e, at.x + near)).any(|c| self.gone.get(&(r * (e.len() + 1) + c)).is_some_and(|&g| g <= t))
        })
    }
}

/// A recorded hole, for opening solid geometry it lies on (floors over plates, walls the level keeps whole).
struct Hole { t: f32, o: V3, n: V3, u: V3, v: V3, discs: Vec<[f32; 3]>, reach: f32 }

pub struct Round {
    pub map: String,
    holes: Vec<Hole>,
    pub tracks: Vec<Track>,
    pub roles: HashMap<i64, String>,
    openings: HashMap<u64, Vec<Opening>>,
    barricades: Vec<Barricade>,
    /// reinforced panels: when, and the reinforcement's middle
    reinforced: Vec<(f32, V3)>,
}

/// A knife's destruction input.
const KNIFE: u64 = 34118943362;

fn quat_axis(q: &[f32], v: V3) -> V3 {
    // r6-dissect writes rotations as (x, y, z, w)
    let (x, y, z, w) = (q[0], q[1], q[2], q[3]);
    let u = v3(x, y, z);
    let t = u.cross(v).mul(2.0);
    v.add(t.mul(w)).add(u.cross(t))
}

impl Hole {
    fn covers(&self, p: V3) -> bool {
        let q = p.sub(self.o);
        if q.dot(self.n).abs() > 0.4 || q.len() > self.reach + 0.5 { return false; }
        let (qu, qv) = (q.dot(self.u), q.dot(self.v));
        self.discs.iter().any(|c| (qu - c[0]).powi(2) + (qv - c[1]).powi(2) <= (c[2] + 0.05).powi(2))
    }
}

impl Round {
    pub fn new(d: &Value, level: &Level) -> Round {
        let map = d["map"]["name"].as_str().or(d["map"].as_str()).unwrap_or("").to_string();
        let mut roles = HashMap::new();
        for (i, t) in d["teams"].as_array().cloned().unwrap_or_default().iter().enumerate() {
            roles.insert(i as i64, t["role"].as_str().unwrap_or("").to_string());
        }
        // tick -> time, from every sample (deaths carry ticks)
        let mut ticks: Vec<(i64, f32)> = Vec::new();
        let mut tracks = Vec::new();
        let mut death_ticks: Vec<Option<i64>> = Vec::new();
        for m in d["movement"].as_array().cloned().unwrap_or_default() {
            let mut s = Vec::new();
            for x in m["samples"].as_array().cloned().unwrap_or_default() {
                let Some(t) = x["time"].as_f64() else { continue };
                if let Some(k) = x["tick"].as_i64() { ticks.push((k, t as f32)); }
                s.push(Sample { t: t as f32, p: v3(f(&x["x"]), f(&x["y"]), f(&x["z"])), yaw: f(&x["aimYaw"]), pitch: f(&x["aimPitch"]), stance: x["stance"].as_f64().unwrap_or(1.0) as f32 });
            }
            // early samples can hold aim 0 before the first look
            for i in 1..s.len() {
                if s[i].yaw == 0.0 && s[i].pitch == 0.0 && (s[i - 1].yaw != 0.0 || s[i - 1].pitch != 0.0) {
                    s[i].yaw = s[i - 1].yaw;
                    s[i].pitch = s[i - 1].pitch;
                }
            }
            // where a still player looks, between their samples: at the place and stance of the sample before
            if let Some(look) = m["look"].as_array().filter(|_| !s.is_empty()) {
                let views: Vec<[f32; 3]> = look.iter().map(|q| [f(&q[0]), f(&q[1]), f(&q[2])]).collect();
                let mut all = Vec::with_capacity(s.len() + views.len());
                let mut k = views.partition_point(|q| q[0] < s[0].t);
                for i in 0..s.len() {
                    all.push(s[i]);
                    let next = s.get(i + 1).map_or(f32::INFINITY, |x| x.t);
                    while k < views.len() && views[k][0] < next {
                        all.push(Sample { t: views[k][0], yaw: views[k][1], pitch: views[k][2], ..s[i] });
                        k += 1;
                    }
                }
                s = all;
            }
            let dt = m["deathTick"].as_i64().filter(|&k| k > 0);
            let lean: Vec<(f32, i8)> = m["postures"].as_array().map(|a| a.iter().filter_map(|x| Some((x["time"].as_f64()? as f32, x["lean"].as_i64().unwrap_or(0).signum() as i8))).collect()).unwrap_or_default();
            tracks.push(Track { name: m["username"].as_str().unwrap_or("").to_string(), team: m["teamIndex"].as_i64().unwrap_or(-1), s, death: None, lean });
            death_ticks.push(dt);
        }
        ticks.sort_by_key(|x| x.0);
        // between the samples on either side, in proportion (samples are sparse: a tick often has none)
        let tick_time = |k: i64| -> Option<f32> {
            if ticks.is_empty() { return None; }
            let i = ticks.partition_point(|x| x.0 < k);
            if i == 0 { return Some(ticks[0].1); }
            if i >= ticks.len() { return Some(ticks[ticks.len() - 1].1); }
            let (a, b) = (ticks[i - 1], ticks[i]);
            if b.0 == a.0 { return Some(b.1); }
            Some(a.1 + (b.1 - a.1) * (k - a.0) as f32 / (b.0 - a.0) as f32)
        };
        for (tr, k) in tracks.iter_mut().zip(&death_ticks) {
            if let Some(k) = k { tr.death = tick_time(*k); }
        }
        for x in d["deaths"].as_array().cloned().unwrap_or_default() {
            let Some(k) = x["tick"].as_i64() else { continue };
            let u = x["username"].as_str().unwrap_or("");
            if let (Some(tr), Some(t)) = (tracks.iter_mut().find(|t| t.name == u && t.death.is_none()), tick_time(k)) {
                tr.death = Some(t);
            }
        }

        // a player who never got up from a down counts as out from the down: on the ground they decide little
        for h in d["health"].as_array().cloned().unwrap_or_default() {
            let u = h["username"].as_str().unwrap_or("");
            for x in h["downs"].as_array().cloned().unwrap_or_default() {
                if !matches!(x["end"].as_str(), Some("finished" | "bledOut")) { continue; }
                if let (Some(tr), Some(t)) = (tracks.iter_mut().find(|t| t.name == u && t.death.is_some()), x["tick"].as_i64().and_then(tick_time)) {
                    tr.death = Some(t);
                }
            }
        }

        // openings, filed under the panel they sit on
        let mut openings: HashMap<u64, Vec<Opening>> = HashMap::new();
        let mut holes: Vec<Hole> = Vec::new();
        let panel_of = |p: V3, slack: f32| -> Option<u64> {
            level.panels.iter().find(|q| q.bb.expand(slack).contains(p)).map(|q| q.entity)
        };
        for h in d["holes"].as_array().cloned().unwrap_or_default() {
            let Some(t) = time(&h["opened"]) else { continue };
            let o = pos(&h["origin"]);
            let discs: Vec<[f32; 3]> = h["discs"].as_array().map(|a| a.iter().map(|d| [f(&d[0]), f(&d[1]), f(&d[2])]).collect()).unwrap_or_default();
            let reach = discs.iter().map(|c| (c[0] * c[0] + c[1] * c[1]).sqrt() + c[2]).fold(0.0f32, f32::max).max(f(&h["width"]).max(f(&h["height"])) / 2.0);
            holes.push(Hole { t, o, n: pos(&h["normal"]), u: pos(&h["u"]), v: pos(&h["v"]), discs: discs.clone(), reach });
            let Some(pe) = panel_of(o, 0.3) else { continue };
            let rect = h.get("gadget").filter(|g| !g.is_null()).map(|_| (f(&h["width"]) / 2.0, f(&h["height"]) / 2.0));
            openings.entry(pe).or_default().push(Opening::Discs { t, o, n: pos(&h["normal"]), u: pos(&h["u"]), v: pos(&h["v"]), discs, rect });
        }
        let mut barricade_cuts: HashMap<u64, Vec<(f32, V3, Option<u64>, u64, f32)>> = HashMap::new();
        for c in d["cuts"].as_array().cloned().unwrap_or_default() {
            let Some(t) = time(&c["time"]) else { continue };
            let obj = c["object"].as_u64().unwrap_or(0);
            let src: u64 = c["source"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0);
            if c["on"].as_str() != Some("map") {
                barricade_cuts.entry(obj).or_default().push((t, pos(&c["position"]), c["type"].as_u64(), src, c["scale"].as_f64().unwrap_or(1.0) as f32));
                continue;
            }
            let Some(inp) = level.inputs.get(&src) else { continue };
            // bullets leave pinholes: only charges, grenades, shotguns and melee open a sightline by a cut
            if inp.strength < 1000.0 || inp.reach < 0.15 { continue; }
            if let Some((h, off)) = inp.breach {
                let m: Vec<f32> = c["rotation"].as_array().map(|a| a.iter().map(f).collect()).filter(|m: &Vec<f32>| m.len() == 9).unwrap_or(vec![1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]);
                let ax = [0, 3, 6].map(|i| v3(m[i], m[i + 1], m[i + 2]));
                let k = c["scale"].as_f64().unwrap_or(1.0) as f32;
                let o = (0..3).fold(pos(&c["position"]), |o, i| o.add(ax[i].mul(off[i] * k)));
                openings.entry(obj).or_default().push(Opening::Breach { t, o, n: ax[2], u: ax[0], v: ax[1], h: (h[0] * k + BREACH_EDGE, h[1] * k + BREACH_EDGE) });
                continue;
            }
            let r = inp.reach * c["scale"].as_f64().unwrap_or(1.0) as f32 + 0.1;
            openings.entry(obj).or_default().push(Opening::Ball { t, c: pos(&c["position"]), r });
        }
        for c in d["cutObjects"].as_array().cloned().unwrap_or_default() {
            if let Some(t) = time(&c["collapsed"]) {
                openings.entry(c["object"].as_u64().unwrap_or(0)).or_default().push(Opening::All { t });
            }
        }

        let mut barricades = Vec::new();
        for e in d["entities"].as_array().cloned().unwrap_or_default() {
            if e["type"].as_str() != Some("barricade") { continue; }
            let Some(from) = time(&e["placed"]).or(time(&e["spawned"])) else { continue };
            let to = time(&e["removed"]).unwrap_or(f32::MAX);
            let q: Vec<f32> = e["rotation"].as_array().map(|a| a.iter().map(f).collect()).unwrap_or_default();
            if q.len() != 4 { continue; }
            let top = pos(&e["position"]);
            let across = quat_axis(&q, v3(1.0, 0.0, 0.0));
            let through = quat_axis(&q, v3(0.0, 0.0, 1.0));
            // the opening's height: down to the first solid under the barricade's top (a sill or the floor)
            let drop = level.solid.first_hit(top.sub(v3(0.0, 0.0, 0.05)), top.sub(v3(0.0, 0.0, 2.6))).map(|x| 0.05 + x * 2.55).unwrap_or(2.2).clamp(0.8, 2.6);
            let w = e["width"].as_f64().map(|x| x as f32).unwrap_or(1.2);
            let c = top.sub(v3(0.0, 0.0, drop / 2.0));
            let hits = barricade_cuts.remove(&e["entity"].as_u64().unwrap_or(0)).unwrap_or_default().into_iter().filter_map(|(t, p, plank, src, scale)| {
                let (at, input) = (p.sub(top), level.inputs.get(&src));
                let strength = input.map(|i| i.strength).unwrap_or(0.0);
                let plank = plank.filter(|&id| id < u32::MAX as u64);
                let reach = match (plank, input) {
                    (Some(_), _) => None,
                    (None, Some(i)) if src != KNIFE => { if strength < 100.0 { return None; } Some((i.half.0 * scale, i.half.1 * scale)) }
                    _ => Some((0.115, 0.095)),
                };
                Some(BoardHit { t, x: at.dot(across.norm()), y: at.z, plank, strong: strength >= 500.0, reach })
            }).collect();
            barricades.push(Barricade { from, to, c, h: v3(w / 2.0, drop / 2.0, 0.08), ax: [across.norm(), v3(0.0, 0.0, 1.0), through.norm()], width: w, gone: break_planks(hits, w) });
        }
        let reinforced = d["entities"].as_array().cloned().unwrap_or_default().iter()
            .filter(|e| e["type"].as_str() == Some("reinforcement"))
            .filter_map(|e| Some((time(&e["placed"]).or(time(&e["spawned"]))?, pos(&e["position"]))))
            .collect();
        Round { map, holes, tracks, roles, openings, barricades, reinforced }
    }

    fn panel_open(&self, entity: u64, a: V3, b: V3, inside: (f32, f32), t: f32) -> bool {
        let Some(list) = self.openings.get(&entity) else { return false };
        let d = b.sub(a);
        let mid = a.add(d.mul((inside.0 + inside.1) / 2.0));
        for o in list {
            match o {
                Opening::All { t: ot } if *ot <= t => return true,
                Opening::Ball { t: ot, c, r } if *ot <= t => {
                    if mid.sub(*c).len() <= *r { return true; }
                }
                Opening::Discs { t: ot, o, n, u, v, discs, rect } if *ot <= t => {
                    let dn = d.dot(*n);
                    if dn.abs() < 1e-6 { continue; }
                    let k = o.sub(a).dot(*n) / dn;
                    let q = a.add(d.mul(k)).sub(*o);
                    let (qu, qv) = (q.dot(*u), q.dot(*v));
                    if let Some((hw, hh)) = rect {
                        if qu.abs() <= *hw && qv.abs() <= *hh { return true; }
                    }
                    if discs.iter().any(|c| (qu - c[0]).powi(2) + (qv - c[1]).powi(2) <= c[2] * c[2]) { return true; }
                }
                Opening::Breach { t: ot, o, n, u, v, h } if *ot <= t => {
                    // where the line meets the panel, not the box's middle, which lies deep in the wall
                    let q = mid.sub(*o);
                    if q.dot(*n).abs() > 1.4 { continue; }
                    if (q.dot(*u) / h.0).abs().powi(6) + (q.dot(*v) / h.1).abs().powi(6) < 1.0 { return true; }
                }
                _ => {}
            }
        }
        false
    }

    /// True when nothing at time t stands between a and b.
    pub fn clear(&self, level: &Level, a: V3, b: V3, t: f32) -> bool {
        let d = b.sub(a);
        let inv = v3(1.0 / d.x, 1.0 / d.y, 1.0 / d.z);
        if self.barricades.iter().any(|bar| bar.blocks(a, b, t)) { return false; }
        for p in &level.panels {
            if let Some(r) = p.bb.segment(a, inv, 1.0) {
                if r.0 > 1e-3 && r.1 < 1.0 - 1e-3 && !self.panel_open(p.entity, a, b, r, t) { return false; }
            }
        }
        self.solid_clear(level, a, b, t)
    }

    /// The level's solid geometry, with holes the replay recorded by time t cut through it.
    fn solid_clear(&self, level: &Level, a: V3, b: V3, t: f32) -> bool {
        if !level.solid.blocked(a, b) { return true; }
        let d = b.sub(a);
        let len = d.len();
        // a hole only covers points within its reach of its centre: when the line passes no open hole that close,
        // nothing can clear it (the same answer, without searching for each surface)
        let dd = d.dot(d).max(1e-9);
        let near = |o: &Hole| {
            let k = (o.o.sub(a).dot(d) / dd).clamp(0.0, 1.0);
            a.add(d.mul(k)).sub(o.o).len() <= o.reach + 0.5
        };
        if !self.holes.iter().any(|o| o.t <= t && near(o)) { return false; }
        let mut from = a;
        for _ in 0..6 {
            let Some(h) = level.solid.first_hit(from, b) else { return true };
            let p = from.add(b.sub(from).mul(h));
            if !self.holes.iter().any(|o| o.t <= t && o.covers(p)) { return false; }
            // past this surface: 5 cm on
            from = p.add(d.mul(0.05 / len));
            if from.sub(a).len() >= len { return true; }
        }
        false
    }

    /// Does the player of track i see track j at time t: any of i's eye points to any of j's body points (j's
    /// body taken at j's own eye points too, for its width and lean)?
    pub fn sees(&self, level: &Level, i: usize, j: usize, t: f32) -> bool {
        let (Some(a), Some(b)) = (self.tracks[i].at(t), self.tracks[j].at(t)) else { return false };
        if a.p.sub(b.p).len() > 120.0 { return false; }
        let from = eyes(&a, self.tracks[i].lean_at(t));
        let mut to: Vec<V3> = body(&b).to_vec();
        for e in eyes(&b, self.tracks[j].lean_at(t)).into_iter().skip(1) { to.push(e); to.push(e.sub(v3(0.0, 0.0, 0.5))); }
        from.iter().any(|&e| to.iter().any(|&p| self.clear(level, e, p, t)))
    }

    /// Where the first solid surface or closed panel stands between a and b, in metres from a (None: nothing there).
    pub fn first_block(&self, level: &Level, a: V3, b: V3, t: f32) -> Option<f32> {
        let d = b.sub(a);
        let inv = v3(1.0 / d.x, 1.0 / d.y, 1.0 / d.z);
        let mut best = level.solid.first_hit(a, b);
        for p in &level.panels {
            if let Some(r) = p.bb.segment(a, inv, 1.0) {
                if r.0 > 1e-3 && r.1 < 1.0 - 1e-3 && best.is_none_or(|x| r.0 < x) && !self.panel_open(p.entity, a, b, r, t) { best = Some(r.0); }
            }
        }
        best.map(|x| x * d.len())
    }

    /// Bullets get from a to b: nothing solid between them, and no panel that is reinforced (soft walls, hatches and
    /// barricades let them through).
    pub fn shootable(&self, level: &Level, a: V3, b: V3, t: f32) -> bool {
        let d = b.sub(a);
        let inv = v3(1.0 / d.x, 1.0 / d.y, 1.0 / d.z);
        for p in &level.panels {
            if p.bb.segment(a, inv, 1.0).is_some_and(|r| r.0 > 1e-3 && r.1 < 1.0 - 1e-3)
                && self.reinforced.iter().any(|(rt, c)| *rt <= t && p.bb.expand(0.3).contains(*c)) { return false; }
        }
        self.solid_clear(level, a, b, t)
    }

    /// How much of player j is in player i's sight at t: 0 to 3 of j's head, chest and legs.
    pub fn shows(&self, level: &Level, i: usize, j: usize, t: f32) -> u32 {
        let (Some(a), Some(b)) = (self.tracks[i].at(t), self.tracks[j].at(t)) else { return 0 };
        let from = eyes(&a, self.tracks[i].lean_at(t));
        body(&b).iter().filter(|&&p| from.iter().any(|&e| self.clear(level, e, p, t))).count() as u32
    }

    /// What blocks a to b at t: "barricade", "panel", "solid" or "" (for checks).
    pub fn blocker(&self, level: &Level, a: V3, b: V3, t: f32) -> &'static str {
        let d = b.sub(a);
        let inv = v3(1.0 / d.x, 1.0 / d.y, 1.0 / d.z);
        if self.barricades.iter().any(|bar| bar.blocks(a, b, t)) { return "barricade"; }
        for p in &level.panels {
            if let Some(r) = p.bb.segment(a, inv, 1.0) {
                if r.0 > 1e-3 && r.1 < 1.0 - 1e-3 && !self.panel_open(p.entity, a, b, r, t) { return "panel"; }
            }
        }
        if let Some(h) = level.solid.first_hit(a, b) { return if h < 0.5 { "solid-near-a" } else { "solid-near-b" }; }
        ""
    }

    pub fn index(&self, name: &str) -> Option<usize> { self.tracks.iter().position(|t| t.name == name) }
}
