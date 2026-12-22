# The round viewer

The Replays screen shows rounds in 2D and, in the desktop app, in 3D. r6-dissect is used only as the parser: the
viewer reads its round exports (JSON, with movement) and draws everything itself (`apps/desktop/src/viewer`). The
code is ported from r6-dissect's own viewer (MIT, see [NOTICE.md](../NOTICE.md)); the panels are the app's.

## Files

| File | What |
| --- | --- |
| `model.ts` | a round export to players, samples, health and posture over time, events, gadgets, drones, shots, effects; match summaries |
| `floors.ts` | floor plans: r6-dissect's calibration (`public/r6-dissect/calibration.json`), plans drawn from the user's 3D level (`maps_plans`, desktop), published plans (siegemaps), or a 5 m grid |
| `session.ts` | the open rounds, the round shown and playback, outside React so the screen finds the same moment when the user comes back |
| `draw2d.ts`, `Map2D.tsx` | the 2D map on a canvas, with hover tips |
| `three/` | the 3D view (desktop only, loaded on first use): `View3D.ts` the scene and cameras, `level.ts` the user's level and rays against it, `cuts.ts` the round's destruction cut into the level by a shader, `skins.ts` the game's pictures on its surfaces, `props.ts` what players put up, `figure.ts` the players' figures |
| `Viewer.tsx`, `panels.tsx`, `viewer.css` | the screen: the match and its rounds, scoreboard, floors, layers (with what the marks mean), kill feed, player card, drone panel, match stats, timeline (which team had more players alive, behind the scrubber) |

Rounds arrive from the library (`store/viewer.ts` `openInViewer`) or as files dropped on the viewer (`.json`
exports, `.rec` replays parsed with `store/parser.ts`, match folders).

## 2D

Players are drawn out to a point where they look, with a cone in front (narrow and long aiming down sights, none while on
a drone or camera, which shows a phone), stance by size and a tail lying down; trails, aim lines (a tick for leaning),
health rings, reloads, downed and dead markers; kill lines, shots, explosions and breaches, pings, gadgets and drones,
reinforcements and barricades, bullet holes, blood, the defuser, and a heatmap of the round (the followed player
only when one is followed). The layers are kept between visits. On the desktop the floor plan button switches
between the clean and detailed plans drawn from the user's level and the published plan.

**Gadgets** (`gadgets.ts`) each have an icon of our own: on a badge filled with the team's colour for an operator's gadget,
outlined in it for what anyone can bring, a small mark for darts and spikes, a circle for gas and fire. Several of a kind
together share one icon with their number. Drones are half a player's size and point where they drive. "Layers" lists the
round's icons with their names. r6-dissect calls many objects after their owner ("Mute gadget" is his nitro cell); they are
named by number, matched to what the owner was setting down over 680 rounds (2026-12-23). Gear that is only worn is left out.
Reinforced walls and barricades lie along their walls.

## 3D (desktop app)

Rounds open in 2D unless the user last used 3D.

**Surfaces** wear the game's own pictures and paint, soft walls and breakable floors included (r6-maps format 15,
`skins.ts`): each vertex names a layer of one compressed texture array and a paint, and overlays (signs, cracks, leaves)
are cut out where their picture ends. Without the graphics card's S3TC support a surface shows its average colour.
Levels before format 13 get plain colours (`PART_COLORS`). From format 16 floors, ceilings, carpets and the low walls beside
stairs are the game's own (`boards`, `sheet`). From format 17 signs and cracks are left out.

**What can be broken** wears no colour of its own: an amber outline (`BREAKS`) runs round every soft wall panel, hatch and
barricade.

**Gadgets** wear the game's own models (`models.ts`, from `Gadgets.glb`, which r6-maps builds from the user's install beside
the levels; `maps_gadgets`): everything placed that has a name and a model, drones, the defuser and the two bombs of the
site being played (`siteBombs`: the pair nearest to where the defenders start, right for 199 of 200 plants). Each has an
outline in its owner's team colour (yellow for the defuser and bombs), which the layer "Outlines around gadgets (3D)" turns
off. Surya Gates get their laser grid, sized to the doorway by the level (`fitGates`); the replay does not say when one is off.

**What players put up** without those models is built in `props.ts` from simple shapes: reinforcements in ribbed steel
with a red frame, sized to their panel; barricades as boards, as wide as the replay says and as tall as the level's
opening (`fitBarricades`), broken as the replay says (below); deployable shields and Talon-8s. In their owner's team colour:
- Black Mirrors (r6-dissect's "Mira gadget", kind 146): clear from the side Mira set them from (their own +z), black
  from the other, in the 1.34 x 0.6 m opening the game's destruction input cuts;
- Kiba Barriers: a flat disc 2.3 m across and 8 cm thick in the plane their rotation gives. In six rounds, all 32
  bullet marks on them lay within 4 cm of that plane and up to about 1.2 m from the middle.

**Opening.** The level is shown as soon as it is parsed; the grid for rays against it (`buildGrid`, flat arrays over the
building and 60 m around it) is made when the window is next idle. On Fortress this took opening from 10.4 s to 3.0 s
in the browser preview (2026-12-22): the old grid used a Map, covered the whole landscape and was built twice.

The round on the floor plans laid flat at each floor's height, or in the level built from the user's own game
(`maps_level`; it never leaves the computer), with the round's holes and blasts cut into soft walls, hatches and
floors.

**Barricades** break plank by plank (`breakPlanks` in `props.ts`), measured on 3,896 barricades hit in 681 rounds
(2026-12-22): rows 14.45 cm tall, three planks across a single door or window and five across a double one, plus stubs on
the posts, which stay up. The two lowest rows of a door are cut elsewhere, so a low punch can leave an L. A plank goes with
its second bullet (some pistols need a third), or its first of strength 500 and more; a knife takes the planks within 9.5 cm of
its point up and down and 11.5 cm sideways: 2, 3, 4 or 6, never three side by side. Of 1,914 planks taken so, 4 were hit again
later, against 11 % of those around them. Checked against a recording of 17 barricades broken on purpose (2026-12-22). Two
punches always make one vaultable; 7 planks do on a single one, not on a double one. The whole barricade goes with 3 knife hits or 20 bullets, or when vaulted, which the game
records itself: they come down when it marks the object collapsed (`cutObjects`), leaving stubs
at the sides. In 120 rounds players crossed a barricade 887 times: 861 after its collapse, 11 after it was removed, 15
through two knife holes one over the other, none through a whole one (2026-12-22).

**Looks** (`looks.ts`, and `uLook` in `skins.ts`): four simpler ways to draw the level are being tried, so that it does not
pass for the game: A painted, B flat, C ink, D model. The lines come from a pass over the finished frame: one over the
distance is straight across any flat surface, so an edge is where it bends. They show only in development builds
(`VITE_LOOKS=1`); others draw the game's own pictures.

**Players** (`figure.ts`) are low-poly figures of our own, posed from the replay: stance, lean, aim, aiming down sights,
sprinting, reloading, shots, vaulting, rappelling, drones and cameras, shields, downed and dead. A pose is a set of joints
worked out for the time shown, so scrubbing works both ways, and steps follow the ground covered, so feet hold it.
The replay does not say which weapon is in hand: everyone holds the same rifle, shield carriers a pistol.

**Soft walls** are drawn as high as their plaster (r6-maps format 14), which often goes on to a ceiling 0.5 to 1 m over
the studs; reinforcements cover the studs only. Bullets open a face when their damage adds up: strength times scale of
the hits within 0.35 m comes to 1000 (two Keratos shots, six rifle hits). Checked on 338 rounds (2026-12-22), with the
points where a bullet marked only the far face as open and points hit again as closed: on matches left out of the fit it
finds 94 % of the open points and wrongly opens 14 % of the closed ones; the old rule, four hits close together, found
65 % and 11 %. Known difference: thin strips the game sometimes drops between bullet holes stay.

- **Free**, like the game's replay camera: drag to look, `W` `A` `S` `D` to move, wheel or `Q` `E` down and up, `Alt`
  slower, `Shift` and `Ctrl` a floor up and down, double-click a spot to glide there, `F` to frame the round.
- **Follow**: behind the followed player's shoulder, looking along their aim; drag to swing, wheel for distance.
- **Eyes**: the followed player's own view.
- **Drone**: over the drone (whatever lies between the camera and the drone is cut away) or through its camera (`C`
  switches); `Up` and `Down` flip through the drones out; the panel says whose drone it is, when it was out and who
  is in its line of sight. **End of prep** goes to the start of the action phase.
- **Top**: straight down.
- `V` cycles cameras. **See through** shows players behind walls as outlines. With a level, **Floor plan** lays the
  plan under it. **Map model…** loads a `.glb` from disk (kept in the window's storage for that map).

## Keys

`Space` play, `←` `→` 1 s, `,` `.` 0.1 s, `[` `]` the round before or after, `1`–`9` a floor, `Esc` stop following.
Click a player (map or scoreboard) to follow them; double-click the 2D map to fit it.

## Web app

2D only: no 3D switch, no levels, and three.js is not loaded. Plans are the published ones.
