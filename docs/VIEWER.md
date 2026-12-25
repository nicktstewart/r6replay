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
| `three/` | the 3D view (desktop only, loaded on first use): `View3D.ts` the scene and cameras, `level.ts` the user's level and rays against it, `cuts.ts` the round's destruction cut into the level by a shader, `skins.ts` the flat colours of its surfaces, `looks.ts` the lines around shapes and how sharp a frame is drawn, `props.ts` what players put up, `figure.ts` the players' figures, `weapons.ts` and `guns.ts` what they hold, `slices.ts` long work spread over frames |
| `Viewer.tsx`, `panels.tsx`, `viewer.css` | the screen: the match and its rounds, scoreboard, floors, layers (with what the marks mean), kill feed, player card, drone panel, match stats, timeline (which team had more players alive, behind the scrubber) |

Rounds arrive from the library (`store/viewer.ts` `openInViewer`) or as files dropped on the viewer (`.json`
exports, `.rec` replays parsed with `store/parser.ts`, match folders).

## 2D

Players are drawn out to a point where they look, with a cone in front (narrow and long aiming down sights, none while on
a drone or camera, which shows a phone), stance by size and a tail lying down; trails, aim lines (a tick for leaning),
health rings, reloads, downed and dead markers; kill lines, shots, explosions, breaches and smoke, pings, gadgets and drones,
reinforcements and barricades, bullet holes, blood, the defuser, and a heatmap of the round (the followed player
only when one is followed). The layers are kept between visits. On the desktop the floor plan button switches
between the clean and detailed plans drawn from the user's level and the published plan.

**Gadgets** (`gadgets.ts`) each have an icon of our own: on a badge filled with the team's colour for an operator's gadget,
outlined in it for what anyone can bring, a small mark for darts and spikes. Several of a kind
together share one icon with their number. Drones are half a player's size and point where they drive. "Layers" lists the
round's icons with their names. r6-dissect calls many objects after their owner ("Mute gadget" is his nitro cell); they are
named by number, matched to what the owner was setting down over 680 rounds (2026-12-23). Gear that is only worn is left out.
Reinforced walls and barricades lie along their walls.

## 3D (desktop app)

Rounds open in 2D unless the user last used 3D.

**Surfaces** are flat (`skins.ts`), so that the level reads at a glance and does not pass for the game: each wears the one
colour its picture and paint (r6-maps format 15) average to, pushed a little and put on nine steps of lightness. It is worked
out once, when the level loads. Overlays (signs, cracks, leaves) are cut out where their picture ends, and only the pictures
with holes, about one in seven, go to the graphics card. Chosen by the founder on 2026-12-23 over the game's own pictures
and three other looks.
Levels before format 13 get plain colours (`PART_COLORS`). From format 16 floors, ceilings, carpets and the low walls beside
stairs are the game's own (`boards`, `sheet`). From format 17 signs and cracks are left out. From format 18 lawns, kerbs and
roads outside the building keep their edges: before, dark gaps and stepped outlines showed between them (Coastline's car park).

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

**Opening.** Everything a map needs before it can be shown (its pieces, the grid for rays against it (`buildGrid`, flat arrays
over the building and 60 m around it), the round's holes) is worked out by generators that `slices.ts` runs in steps of 10 ms,
while the shaders compile, so the window goes on answering. The longest time it stood still went from 0.9 to 2.7 s to 0.1 to
0.26 s on Villa, Lair and Coastline, and opening takes as long as before (production build, 2026-12-23). A round is not drawn
until its shaders are compiled. Which pieces of a cut wall hang on nothing (`dropIslands`) takes 22 to 84 ms a round instead
of 231 to 1105, with the same result in all 17 rounds compared.

The round on the floor plans laid flat at each floor's height, or in the level built from the user's own game
(`maps_level`; it never leaves the computer), with the round's holes and blasts cut into soft walls, hatches and
floors.

**Gridlock's Trax** (`viewer/trax.ts`, `three/trax.ts`): the game stores a pad folded, 18 cm wide, and opens it with an animation,
so the open pad is drawn by us. The canister becomes the first pad; the others fly out of it folded, land about 0.4 s later and open in
0.55 s. A pad is 1.0 m from side to side with every pad turned the same way, and stops at the pads already there and at walls;
it hangs over edges at full size. Set beside a recording of two throws (Club House, 2026-12-23) the same pads stay small. The three
`50FB6C54` objects are the flying pieces used over again, and are not drawn.

**Gas pipes and fire extinguishers** are parts of their own in levels from r6-maps format 19 (`breakable:object:<entity>`), shown
until the replay's state of that object becomes 0 (`gone` in `model.ts`): it does as each bursts. A pipe leaves its stub.

**Smoke, gas, fire and swarms** (`viewer/clouds.ts`, both views; layer "Explosions, breaches and smoke") start and end when
the replay's effects channel says. Gas, fires and Grim's swarms have every point they spread to. Gas is yellow, a swarm its team's colour. Smoke grenades,
extinguishers and Capitão's smoke bolt have only a centre. A recording made for it (Club House, 2026-12-23), set beside the
Eyes camera at the same moments, gives their size, look and time: a smoke grenade reaches 2.4 m around and 2.6 m up, fills in
1 s, hides everything and is gone after 13.1 s; an extinguisher reaches 3 m, at once, for 4.9 s (its effect runs to 7); gas
stays 1 s longer than its effect, fire 0.7 s. The smoke bolt is drawn as a smoke grenade, Fenrir's gas by eye: neither was filmed.
In 3D (`three/smoke.ts`) those spread from the centre through the level, so walls and floors stop them, but not barricades
or panels, and holes shot in a wall do not let them out; in 2D they are a plain circle. At most 44 puffs a cloud, laid out
a little each frame before they are needed. With "See through" on, smoke is thinner and players show through it; off, it
hides what is behind it. Rounds without the effects show the clouds placed as objects.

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

**Hard breaches** open a square with rounded corners centred on the charge (`BREACH_EDGE` and `BREACH_ROUND` in `cuts.ts`): after
254 Hard Breach Charges the nearest of 756 later hits on the same reinforcement is 0.53 m away straight up or sideways and 0.67 m
diagonally. S.E.L.M.A. opens about 1.7 by 0.6 m the same way, and an Exothermic Charge about 2.2 m across, up to 1.1 m above the
charge, down to a low lip of the reinforcement (`BREACH_LIP`). Line of sight (`sight/src/round.rs`) uses the same shapes (2026-12-23).

**Lines** (`looks.ts`) come from a pass over the finished frame: one over the distance is straight across any flat surface, so an
edge is where it bends.

**Speed.** The level's blocks are joined by material and cut into pieces of about 12,000 triangles (`pieces` in `level.ts`), so what
is behind the camera is not drawn. On Clubhouse a pixel costs about half of what it did, and 1.2 instead of 2.1 million triangles
are drawn (2026-12-23). When frames take over 21 ms, `LookPass` draws fewer pixels, down to half along each side; a step that does
not help is taken back. A level loads in steps and its shaders compile while the screen goes on. The passes that bring old
rounds up to date wait while a replay is on screen (`store/watching.ts`): each round held the screen for about a tenth of a second.

**Players** (`figure.ts`) are low-poly figures of our own, posed from the replay: stance, lean, aim, aiming down sights,
sprinting, reloading, shots, vaulting, rappelling, drones and cameras, shields, reviving, downed (on their back on one arm, a hand on the wound, dragging themselves), planting (lower than a crouch, the left knee up and the right on the floor, both hands in the open
case; after Ubisoft's own pictures, as the replay only says when it starts and ends and stops the player's track) and disabling (the same,
holding a tablet) and dead. The case lies where the replay puts the planter, so the body is drawn behind it. A pose is a set of joints
worked out for the time shown, so scrubbing works both ways, and steps follow the ground covered, so feet hold it.
They hold what they have in hand (`weapons.ts`): the replay says when a weapon is drawn, fired, reloaded or put away, and
when a gadget is used. Right before the first shot of 99.4 % of 8,370 spells of shooting it was the weapon then fired. The shapes
are our own, one for each class (`guns.ts`: rifle, submachine gun, machine gun, shotgun, marksman rifle, pistol, launcher,
hammer), with a box for a gadget and a phone; a long gun not in hand hangs on the back. One geometry holds them all and only
the part in hand is drawn.

**Yokai drones** hover tilted, so which way one points is not certain (half are off by more than 24°): its card says so, as it
does for the others whose direction is a guess.

**Maps the parser does not know** (`mapNames.ts`) are called "Unknown map", never "Map(408127340483)". That number is Yacht: all
199 objects cut in the four rounds of such a match are in Yacht's level and in no other. `maps.rs` finds its level by the same name.

**Soft walls** are drawn as high as their plaster (r6-maps format 14), which often goes on to a ceiling 0.5 to 1 m over
the studs; reinforcements cover the studs only. Bullets open a face when their damage adds up: strength times scale of
the hits within 0.35 m comes to 1000 (two Keratos shots, six rifle hits). Checked on 338 rounds (2026-12-22), with the
points where a bullet marked only the far face as open and points hit again as closed: on matches left out of the fit it
finds 94 % of the open points and wrongly opens 14 % of the closed ones; the old rule, four hits close together, found
65 % and 11 %. Known difference: thin strips the game sometimes drops between bullet holes stay.

- **Free**, like the game's replay camera: drag to look, `W` `A` `S` `D` to move, wheel or `Q` `E` down and up, `Alt`
  slower, `-` and `=` change the speed (a quarter to eight times), `Shift` and `Ctrl` a floor up and down, double-click a spot to glide there, `F` to frame the round.
  To check maps, put a file `map-check.json` holding `{}` in the data folder: **Map check** (in the sidebar and on the viewer) lists every map with
  its latest match and a tick, and `F2` saves a numbered picture and where it was taken (`matches/check/`).
- **Follow**: behind the followed player's shoulder, looking along their aim; drag to swing, wheel for distance.
- **Eyes**: the followed player's own view, exactly along their aim (no easing, which trailed fast turns).

  The aim comes from `sampleAt`: the samples' aims and r6-dissect's `look`, the view while a body stands still. Exports
  without `look` (parsers before December 23, 2026) drift in between. `eyeOf` places the eyes where the game's camera
  is: 1.47 m up standing, 0.94 m crouched; a lean moves them 0.21 m to the side and tilts the view 7.5°. Laid over a
  recording, 15 of 16 fast turns in three rounds match to the video frame. Against 1,336 aimed first shots, 4.9 % are over
  5° off (13.3 % before), half of them within 0.6°. The 3D figures are sized so their heads are at that height.

  While the player aims down sights, Eyes zooms in as their sight does (`zoom.ts`), with the replay's own aiming state easing it
  in and out. The replay names the sight on each weapon by number; the numbers of the 2.5x and 3.5x scopes come from the game's
  own attachment records (Y11S4), everything else is 1x, and Kali's rifle counts as its first step (3.5x since Y11S3, 5x before:
  the replay does not say which step is on). The field of view is multiplied as in Ubisoft's
  [table](https://www.ubisoft.com/en-us/game/rainbow-six/siege/news-updates/3IMlDGlaRFgdvQNq3BOSFv/guide-to-ads-sensitivity-in-y5s3):
  0.9 at 1x and 0.42 at 2.5x; 3.5x is not in it and is read off between 3x and 4x (0.325). Follow and the cameras do not zoom.

  While the followed player looks through a camera or drone, both go there: Follow just behind and over a drone, or
  through a camera; Eyes through either. The replay names the camera and where it is turned (r6-dissect's `views`), so
  rounds stored before that keep the player's own view until they are read again from their `.rec`. A drone's tilt while
  it drives is not in the replay (it looks level), and neither is the heading of a camera gadget lying on a floor: the
  player's card says so.
- **Drone**: over the drone (whatever lies between the camera and the drone is cut away) or through its camera (`C`
  switches); `Up` and `Down` flip through the drones out; the panel says whose drone it is, when it was out and who
  is in its line of sight. **End of prep** goes to the start of the action phase.
- **Top**: straight down.
- `V` cycles cameras. **See through** shows players behind walls as outlines. With a level, **Floor plan** lays the
  plan under it. **Map model…** loads a `.glb` from disk (kept in the window's storage for that map).

## Who looks through what

Follow and Eyes go to the camera or drone the followed player is on (`views` in r6-dissect's export). Recordings start
with the attackers on their drones already, which exports made before December 23, 2026 leave out; older ones have no
views at all. `viewer/views.ts` fills those from the drones' own movement: in the preparation phase the owner's last
moving drone (right 95 % of the time), later only while the player is on a drone or camera and one of their drones
moves (97 %). The 2D card says when it was worked out. Rounds whose recording is still in the game's folder are read again.

## Sound

`viewer/sounds.ts` turns the replay's sounds into steps, shots, explosions and breaking barricades with a place and a
time. Reach: sprint 15 m, walk 10 m, guns 45 m, blasts 40 m, barricades 15 m; steps on another floor carry 0.6 as far.
Only the two step distances are measured; the rest are estimates. Walls are not counted.

- **What the followed player could hear** (a layer, on by default): rings where the sounds came from in 2D and 3D, and
  marks around the player that point to them.
- **Listen** (`listen.ts`, off by default): the same sounds made by the app and placed around the followed player's head.
  Nothing is taken from the game. Silent above 2×.

## Your recording

Optional and closed by default: the button only appears once a recordings folder is chosen in Settings, or a video is
dropped on the viewer.

A recording (OBS, ShadowPlay…) of the round can play beside the map (`viewer/recording/`, `VideoPane.tsx`).

- **Finding it:** a folder chosen once, or a file dropped on the viewer. File times pick the candidates.
- **Lining it up:** only the sound track of the round's part of the file is read (`mp4.ts`), and the player's own shots
  in the replay are matched to its bangs (`align.ts`). 8 of 8 test rounds came within 0.03 s. With too few shots, or in
  a container the reader does not know (MKV), it uses the clocks and says it may be a second off; arrows move it.
- **In step:** at playback the video's clock leads and the replay follows it, so they do not drift.
- **Privacy:** videos are read in place, never copied or uploaded. The desktop app only lists and opens video files.

## Keys

`Space` play, `←` `→` 1 s, `,` `.` 0.1 s, `[` `]` the round before or after, `1`–`9` a floor, `Esc` stop following.
Click a player (map or scoreboard) to follow them; double-click the 2D map to fit it.

## Web app

2D only: no 3D switch, no levels, and three.js is not loaded. Plans are the published ones.
