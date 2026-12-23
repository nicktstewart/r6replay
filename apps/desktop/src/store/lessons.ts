// What the coaches teach in each focus area (docs/COACHING.md, "Lessons"): why it matters, the steps in the order to
// learn them, and how to practise one number. A step names the measure that checks it; one without a measure is
// something a replay does not show, and the screens say so.
import type { AreaId } from './focus';

export type Step = { do: string; /** the measure of the area that checks it */ see?: string };
export type Lesson = {
  why: string; steps: Step[];
  /** of the 26 coaches whose videos were read (2026-12), how many teach it (absent: not counted) */
  coaches?: number;
};
export const COACHES = 26;

/** Where raw aim is trained: the task Aimlabs itself recommends for one-taps in Siege (docs/COACHING.md "Raw aim"). */
export const AIM_DRILL = {
  name: 'Siege Six Shot 1.5x',
  url: 'https://go.aimlab.gg/v1/redirects?link=aimlab%3a%2f%2fworkshop%3fid%3d2786533833&link=steam%3a%2f%2frungameid%2f714010',
};

export const LESSONS: Record<AreaId, Lesson> = {
  gunfights: {
    coaches: 14,
    why: 'Most fights are decided by who has less to move. A crosshair already at head height on the right edge needs no flick, only a click.',
    steps: [
      { do: 'Walk with your crosshair at head height, also when no one is near. The second bar of a barricaded door is about right.', see: 'lowView' },
      { do: 'Clear a room edge by edge: door frame, window, desk. Rest the crosshair where a head would appear, not on the empty wall between.', see: 'height' },
      { do: 'Move your aim to the next angle before your body gets there.', see: 'preAim' },
      { do: 'Know where they are? Start shooting just before you see them, in a short burst at head height.', see: 'prefireHit' },
    ],
  },
  angles: {
    coaches: 19,
    why: 'Two enemies who can see you do not take turns. So fight them one at a time, from a spot that shows little of you.',
    steps: [
      { do: 'Before a fight, ask who can see you right now. Use a wall, a smoke or a teammate until the answer is one.', see: 'exposed' },
      { do: 'Stop sprinting one corner early and walk the rest with your gun up.', see: 'sprintFight' },
      { do: 'Walk once you are near them: sprinting is heard from about 15 m, walking from about 10.', see: 'loudRun' },
      { do: 'Stand a step or two back from the corner you peek or hold.', see: 'hug' },
      { do: 'Take a quick look first: out and straight back in. Then decide whether to fight.' },
      { do: 'Never look twice from the same spot at the same height: crouch, stand, or take another side.', see: 'sameAngle' },
      { do: 'Hold from behind cover with a narrow view. If they swing you, you should be the one half hidden.', see: 'stillSwung' },
    ],
  },
  after: {
    coaches: 12,
    why: 'A kill tells the whole enemy team where you are. The next one is already on the way, looking at the spot you shot from.',
    steps: [
      { do: 'Got a kill? Take two steps to new cover before anything else.', see: 'refrag' },
      { do: 'Reload only once you are behind something hard. Half a magazine is enough for the next fight.', see: 'diedReloading' },
      { do: 'Let a hurt enemy go. They run to a teammate or to an angle they picked.', see: 'chase' },
      { do: 'Aim where the teammate of the one you killed would come from.' },
    ],
  },
  fights: {
    coaches: 15,
    why: 'The same fight can be right at 3v4 and wrong at 4v3. Whoever is behind has to take risks, so when you are ahead, let them.',
    steps: [
      { do: 'Say the count out loud after every death: 4v3, 3v3.' },
      { do: 'Ahead: stay near a teammate, hold a crossfire and refuse 1v1s.', see: 'advantage' },
      { do: 'Ahead with the clock on your side: do not walk into someone who is holding still.', see: 'needless' },
      { do: 'Behind with the clock against you: force a 1v1 while there is still time.', see: 'passive' },
      { do: 'On attack, always do something with the time: a drone, a gadget, or the next room.', see: 'idle' },
      { do: 'Start the plant with 40 s left or more.', see: 'clock' },
    ],
  },
  trading: {
    coaches: 16,
    why: 'A death that is traded costs your team nothing. The first enemy to win a fight is looking at your teammate and has just emptied half a magazine: it is the easiest kill of the round.',
    steps: [
      { do: 'Stay one step behind a teammate who pushes: close enough to swing, far enough not to die with them.', see: 'position' },
      { do: 'A teammate drops: swing their killer at once, before they reload or move.', see: 'tradeTry' },
      { do: 'Take your own fights where a teammate can answer.', see: 'tradeable' },
      { do: 'Stand so the two of you see the same doorway from different sides.', see: 'crossfire' },
      { do: 'Look at your teammates’ outlines: where they aim is where the next fight is.' },
    ],
  },
  info: {
    coaches: 21,
    why: 'This is what coaches talk about most. Knowing where someone is turns a coin flip into a fight you start with the crosshair already on them.',
    steps: [
      { do: 'In prep, park your drone inside, near the door or window you will use. Do not lose it on the site.', see: 'dronesLost' },
      { do: 'Look through it right before you go in.', see: 'entryDrone' },
      { do: 'Drone one or two rooms ahead, no more, then get off and take that space while it is fresh.', see: 'droneAct' },
      { do: 'You have two drones. Use the second one before the fight you are unsure about.', see: 'droneLeft' },
      { do: 'On defence, shoot every drone you see: they play slower without them.', see: 'droneHunt' },
      { do: 'Hear a step? Stop, so your own steps do not cover theirs, and turn to where they have to come from.', see: 'heardFace' },
      { do: 'Dead? Take a camera or a living drone and call what your team cannot see.', see: 'afterDeath' },
    ],
  },
  utility: {
    coaches: 18,
    why: 'Do not take a fair fight. A flash, a grenade or a trap makes them look away, move or lose health before you peek.',
    steps: [
      { do: 'Before a room someone may be in, throw first.', see: 'gadgetFirst' },
      { do: 'Go in right behind it. A flash is worth two or three seconds.', see: 'flashAct' },
      { do: 'Your trap went off? They are hurt, slowed or looking down: swing or pre-fire that spot now.', see: 'trapAct' },
      { do: 'Never die with something left. Use it early on the room you need, not late on nothing.', see: 'unused' },
    ],
  },
  roaming: {
    coaches: 13,
    why: 'Time belongs to the defenders. Every second attackers spend on you, away from the site, is one they do not have for the plant. A kill is a bonus.',
    steps: [
      { do: 'Stay alive through the first minute, even if you do nothing else.', see: 'earlyNothing' },
      { do: 'Decide in prep where you will fall back to, and which way.' },
      { do: 'Shoot the drone, let them know someone is there, then leave before they come in.', see: 'heldOff' },
      { do: 'Never trade your life for nothing: no 50-50 far from the site.', see: 'emptyRoam' },
      { do: 'A quiet side is only worth holding until they show where they push. Then go back to the site, or to a teammate near the fight.', see: 'quietSide' },
      { do: 'Be back at the site with a minute left.', see: 'back' },
    ],
  },
  attack: {
    coaches: 15,
    why: 'The attack is won by the plant. Pick where it goes down at the start of the round, and only take the rooms and fights that lead there.',
    steps: [
      { do: 'Get inside early: waiting at a window for someone to peek uses up your own clock.', see: 'inside' },
      { do: 'Keep the defuser with the group. If you go off alone, drop it for a teammate first.', see: 'carrier' },
      { do: 'When a teammate plants, watch the way the defenders will come.', see: 'cover' },
      { do: 'After the plant, hide where you can see the defuser and let them come.', see: 'postPlant' },
    ],
  },
  impact: {
    why: 'Kills are the result, not the method. If this area is behind while your aim is fine, the reason is usually which fights you take.',
    steps: [
      { do: 'Watch one fight you lost and ask: did I know they were there, and could only one of them see me?', see: 'duelWin' },
      { do: 'Take the first fight of the round only with a drone, a camera or a gadget behind it.', see: 'openingWin' },
      { do: 'Aim for the head: one bullet there always kills.', see: 'head' },
    ],
  },
  predict: {
    coaches: 11,
    why: 'Once they have seen you somewhere, that spot gets checked first: this fight, and next round.',
    steps: [
      { do: 'Marked or droned? Leave for another room or at least another angle before they arrive.', see: 'spotted' },
      { do: 'On a site you defended before, start somewhere else.', see: 'sameSpot' },
      { do: 'Change your way in after two rounds.', see: 'sameEntry' },
      { do: 'Learn one solid default per site first, then vary it.' },
    ],
  },
  clutch: {
    coaches: 12,
    why: 'Nobody wins a 1v3. You win three 1v1s, one after the other, and the clock decides how fast.',
    steps: [
      { do: 'Stop for a moment and count: how many, where, how long.' },
      { do: 'Break it up: move until only one of them can see you, then fight that one.', see: 'clutchOne' },
      { do: 'As the last defender, let them come to you: they have to plant.', see: 'lastDefender' },
      { do: 'After each kill, move to an angle they have not seen.' },
    ],
  },
};

/** Advice and a practice routine for the measures that do not carry their own (gunfights.ts has theirs). */
export const TEACH: Record<string, { advice: string; drill: string }> = {
  lowView: { advice: 'Look at walls and door frames, not at the floor in front of you. If you see your own feet or the carpet, your crosshair is too low.', drill: 'Custom game, 5 minutes: walk from spawn to the site without the crosshair dropping below the second bar of the doors you pass.' },
  exposed: { advice: 'Two angles means two enemies shooting at you. Move sideways until a wall covers one of them, then take the other.', drill: 'For one match, stop for half a second before every peek and count the openings that face you.' },
  lookThere: { advice: 'Aim at the way they are most likely to come, not at the last place you saw them. If two ways are possible, close one or leave it to a teammate.', drill: 'After each death, name the door they came through and the one you were looking at.' },
  sameAngle: { advice: 'They saw where your head was and are aiming at it. Wait a second, change height, or go round.', drill: 'For one session, crouch or change sides on every second peek.' },
  noCover: { advice: 'Go along the walls and from cover to cover, and cross open rooms only after a drone or a flash.', drill: 'Custom game, 5 minutes: walk your usual way in and find a route that never leaves you more than a step from cover.' },
  refrag: { advice: 'Move first, look second, reload third. Two steps to other cover are enough to make their pre-fire miss.', drill: 'For one session, say “move” out loud after every kill.' },
  diedReloading: { advice: 'You rarely need a full magazine. Reload behind a wall, after you have moved, and switch to your secondary if someone comes.', drill: 'For one session, do not reload until you have changed cover.' },
  chase: { advice: 'You know they are hurt and where they went. Hold the way back out, or tell a teammate: they are easy to finish later.', drill: 'For one session, stay where you are for 3 s every time an enemy runs from you.' },
  advantage: { advice: 'When you are two or more ahead, the usual way to lose is one lonely fight at a time. Stand next to a teammate and make them come to both of you.', drill: 'After the second kill of a round, go to your nearest teammate before you do anything else.' },
  passive: { advice: 'Waiting usually loses this round. Find the enemy who is on their own and take that fight while you still have the time to plant or defuse.', drill: 'When you are behind with a minute left, pick a target and a route within 5 s.' },
  idle: { advice: 'If you have stood still for ten seconds, do one of three things: put a drone in, use a gadget, or take the next room. Waiting is fine when you hold a flank for the team, or watch a camera.', drill: 'On attack, set yourself one goal for each half minute: outside room, wall open, on site.' },
  clock: { advice: 'Work back from the plant: 40 s to plant and hold means your team has to be in the room next to the site with about a minute and a half left.', drill: 'On attack, read the clock when you get inside and when the push starts. Try to do both 10 s earlier next round.' },
  tradeable: { advice: 'Before you peek, look for a teammate’s outline. No one close enough to swing after you? Wait for them, or fight from cover you can go back behind.', drill: 'For one match, only start a fight when you can name the teammate who would trade you.' },
  crossfire: { advice: 'Do not stand next to your teammate. Take the other side of the same door, so the enemy can only face one of you.', drill: 'At the start of each defence round, choose a door together with one teammate and hold it from two sides.' },
  position: { advice: 'Follow the teammate who is pushing, one step behind and off to the side. Far away, or behind a reinforced wall, you cannot help them.', drill: 'For one match, choose one teammate each round and never be more than a room away from them.' },
  tradeTry: { advice: 'Swing within two seconds. Their killer is looking at your teammate, hurt or reloading. Losing that fight is still better than not taking it.', drill: 'For one session, move toward the shot every time a teammate near you goes down.' },
  traded: { advice: 'This depends on your team too. What you can change: fight near them, and tell them where you are about to peek.', drill: 'For one match, call every peek a second before you take it.' },
  drone: { advice: 'Before your first fight of the round, look once. Even an old drone tells you which rooms are empty.', drill: 'For one session, no first peek of the round without a drone or a camera before it.' },
  entryDrone: { advice: 'Park the prep drone where you plan to go in, facing the door. Then the check before you enter takes three seconds.', drill: 'This week, name the room your drone is in before each attack round starts.' },
  droneAct: { advice: 'What a drone shows is old after about ten seconds. Look at the next room only, get off, and walk in behind it.', drill: 'For one session, count to five after you put the drone away: by then you should be moving.' },
  droneLeft: { advice: 'A drone in your pocket tells you nothing. Send it before the first fight you are unsure about, and pick it up again if it lives.', drill: 'On attack, try to have used your second drone with 1:30 left.' },
  dronesLost: { advice: 'Stop outside the site, hide it under or behind something, and leave. You have seen enough once you know the site and a few operators.', drill: 'For one session, end every prep phase with your drone alive.' },
  droneHunt: { advice: 'Reinforce first, then use the rest of prep to look at the drone holes and under the furniture near you. Keep shooting them after prep as well.', drill: 'Each defence round, try to get one drone before the action phase starts.' },
  afterDeath: { advice: 'You are still in the round after you die. Take a camera or a living drone near the fight and say what you see: your teammate already sees their own screen.', drill: 'For one session, switch to a camera or drone within five seconds of every death, and make one call from it.' },
  gadgetFirst: { advice: 'Before you enter a room someone may be in, throw first and go in right behind it.', drill: 'For one match, use one gadget before your first fight of every attack round.' },
  unused: { advice: 'Pick the first room you must fight for and use it there. A grenade that only moves someone out of a corner has done its job.', drill: 'For one session, look at your gadget count at 1:30. Still full? Use one now.' },
  flashAct: { advice: 'Do not throw it to be safe, throw it to go in. Stand at the door before you throw, and move when it goes off.', drill: 'Custom game, 5 minutes: throw, and be through the door within a second of the flash.' },
  trapAct: { advice: 'A trap is a signal. Pre-fire the spot, swing it, or tell the teammate who is closest.', drill: 'In prep, stand where you could swing your own trap from, and start the round there.' },
  heldOff: { advice: 'Show yourself once, make them drone you, then go. Being looked for is worth more than a risky kill.', drill: 'Each time you roam, count how long two attackers were busy with you.' },
  emptyRoam: { advice: 'If you have not cost them time yet, your life is worth more than the fight. Fall back one room and do it again.', drill: 'Before each roam, choose two rooms to fall back through.' },
  earlyNothing: { advice: 'In the first minute they have drones, gadgets and full numbers. Let them use those up on empty rooms, and fight when they have to hurry.', drill: 'For one session, take no fight you could avoid until the clock shows 2:00.' },
  quietSide: { advice: 'Keeping one side quiet has value until the push shows itself. Once a teammate dies on the other side, the round is decided there: fall back to the site first, and join the fight from there.', drill: 'For one session, move every time a teammate dies far away and nobody has come your way.' },
  back: { advice: 'At one minute left, the site is the only place that matters. Start walking at 1:15, by the way you planned.', drill: 'For one session, look at the clock every time you change rooms.' },
  inside: { advice: 'Use the first seconds: drone while you walk, open the barricade, look, go in. Defenders set up their crossfires while you wait outside.', drill: 'For one session, aim to be inside when the clock shows 2:30.' },
  carrier: { advice: 'If you carry it, stay where a teammate can pick it up. Going for a flank or a solo entry? Drop it first.', drill: 'At the start of each attack round, look who has the defuser. If it is you, choose who you walk with.' },
  postPlant: { advice: 'The clock now works for you. Hold one spot that sees the defuser and stay alive there.', drill: 'After every plant, find cover before you look for a fight.' },
  cover: { advice: 'The planter cannot shoot. Stand between them and the door the defenders will use, and look away from the plant.', drill: 'When you see a teammate start to plant, name the door you are holding.' },
  lostOutA: { advice: 'If teammates are fighting and no one is near you, that is your sign to go to them, or to come in from the other side at the same moment.', drill: 'For one session, move each time a teammate dies somewhere you are not.' },
  kpr: { advice: 'More kills come from better fights, not from more of them. Start with the area above that is furthest behind.', drill: 'After each match, watch one fight you won and one you lost, and name the difference before the first shot.' },
  damageDealt: { advice: 'Damage without kills often means your first bullets land low. Raise the crosshair before you speed up.', drill: 'Shooting range, 5 minutes: first bullet to the head only, at 10 and at 20 m.' },
  openingWin: { advice: 'The first fight is worth the most, so take it with something extra: a drone on them, a flash, or a teammate next to you. Without that, let someone else open.', drill: 'For one session, use a drone or a gadget before every opening fight.' },
  spotted: { advice: 'They now know the room and will come with a pre-fire. Go to the next room or to the other side of this one, then hold the way they will enter.', drill: 'For one session, move every time you know you were seen, before you do anything else.' },
  sameSpot: { advice: 'Have two spots for every site and take the other one the second time.', drill: 'Before the round, say where they saw you last, and pick somewhere else.' },
  sameEntry: { advice: 'If it worked twice, they are waiting there now. Use the next window, or let a teammate keep them busy at the old one.', drill: 'On the third attack round, start from another side.' },
  clutch: { advice: 'Do not rush to meet them. Get to cover first, then take the one who is alone.', drill: 'After each clutch, won or lost, watch it once from the enemy’s side.' },
  clutchOne: { advice: 'If two can see you, do not shoot: move. Use a wall or a doorway so they have to come through one at a time.', drill: 'Team Deathmatch, one game: leave every fight in which a second enemy appears.' },
  lastDefender: { advice: 'They have to come to you or plant. Find a spot that sees the likely plant and wait for the first of them.', drill: 'For one session, do not move for the first 10 s after you become the last defender, unless they already see you.' },
};

/** The one line to hold on to while playing, for the number that needs work; an area's own cue when there is none. */
export const CUES: Record<string, string> = {
  height: 'Crosshair at head height, always.',
  preAim: 'Aim at the next angle before you get there.',
  reaction: 'Be ready to shoot before you see them.',
  prefireHit: 'Pre-fire only where you know they are.',
  lowView: 'Eyes up: walk with your crosshair at head height.',
  exposed: 'One enemy at a time.',
  lookThere: 'Look where they will come from.',
  sprintFight: 'Walk the last corner.',
  loudRun: 'Stop sprinting when they are close.',
  hug: 'Step back from the corner.',
  sameAngle: 'Never the same peek twice.',
  noCover: 'Move from cover to cover.',
  refrag: 'Got a kill? Move.',
  diedReloading: 'Reload behind cover, not in the open.',
  chase: 'Let the hurt one go.',
  advantage: 'Ahead? Make them come to you.',
  needless: 'Do not peek when they have to come.',
  passive: 'Behind? Make something happen.',
  clock: 'Commit with a minute left.',
  tradeable: 'Fight where a teammate can trade you.',
  traded: 'Fight where a teammate can trade you.',
  crossfire: 'Hold it together, from two angles.',
  position: 'Stay close enough to trade.',
  tradeTry: 'Teammate down? Swing now.',
  heardFace: 'Footsteps? Turn to them first.',
  afterDeath: 'Dead? Get on a camera and talk.',
  quietSide: 'Quiet too long? Back to site.',
  droneAct: 'Drone it, then go there.',
  dronesLost: 'Hide your drone before you leave it.',
  droneHunt: 'Shoot every drone you see.',
  flashAct: 'Flash, then go in with it.',
  trapAct: 'Trap goes off? Go.',
  heldOff: 'Waste their time, then get back to site.',
  emptyRoam: 'Roam to waste their time, not to die.',
  earlyNothing: 'Stay alive for the first minute.',
  postPlant: 'Planted? Let them come to you.',
  carrier: 'Carrying the defuser? Stay with the team.',
  cover: 'Someone plants, you cover.',
  lostOutA: 'Fight when your team fights.',
  duelWin: 'Win the fights you choose.',
  kpr: 'Win the fights you choose.',
  damageDealt: 'Win the fights you choose.',
  head: 'Aim for the head, not the body.',
  openingWin: 'First fight: only with information.',
  spotted: 'Spotted? Move.',
  sameSpot: 'A new spot every time.',
  sameEntry: 'A new way in every round.',
  clutch: 'Last alive: stop, listen, one at a time.',
  clutchOne: 'Last alive: stop, listen, one at a time.',
  lastDefender: 'Last alive: stop, listen, one at a time.',
};
