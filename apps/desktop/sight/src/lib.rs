//! Line of sight and walkable space for replay rounds, from a 3D level that r6-maps built from the user's own
//! Rainbow Six Siege install. The level never leaves the user's computer: only the facts computed here (numbers
//! per fight and per player) are stored, shipped in the Tier 1 pack or shown. Desktop app only; the web viewer has
//! no level (the web version is not used for coaching).
//!
//! `facts(level, nav, export)` gives `{v, map, duels: [...], space: {...}}` for one round.

pub mod duels;
pub mod geom;
pub mod habits;
pub mod level;
pub mod nav;
pub mod plan;
pub mod round;
pub mod space;
pub mod vector;

use serde_json::{json, Value};

/// Bumped when the facts change meaning: rounds with an older version get them again.
pub const VERSION: u32 = 4;

pub fn facts(level: &level::Level, nav: &nav::Nav, d: &Value) -> Value {
    let r = round::Round::new(d, level);
    json!({
        "v": VERSION,
        "map": level.map,
        "duels": duels::duel_facts(level, nav, &r, d),
        "habits": habits::habit_facts(level, nav, &r, d),
        "space": space::space_facts(level, nav, &r, d),
    })
}
