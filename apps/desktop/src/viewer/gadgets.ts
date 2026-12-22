// What each thing on the map is, and its icon in the 2D view. r6-dissect names what it knows; the rest it calls after
// the owner ("Mute gadget"). Those are mostly the gadgets every operator can bring (each operator's barbed wire, nitro
// cell or claymore has its own number), so they are named here by number: each was matched to the item its owner was
// setting down or throwing at that moment, over 680 rounds. A number not seen yet is matched the same way in its own round.
// The icons are drawn for R6 Replay: nothing is taken from the game.

/** 24 x 24 paths: what is stroked, and what is filled. */
type Glyph = { s?: string; f?: string };

export const GLYPHS = {
  // ----- what several operators bring
  wire: { s: 'M3 15.5c2-7 5-7 6 0s4 7 6 0 4-7 6 0M3 8.5c2 7 5 7 6 0s4-7 6 0 4 7 6 0M6 4v3M12 17v3M18 4v3' },
  claymore: { s: 'M4 15V9c5-3 11-3 16 0v6c-5-2.5-11-2.5-16 0ZM7 15.5 5.5 20M17 15.5 18.5 20', f: 'M8 9.5h2v2H8zM11 9h2v2h-2zM14 9.5h2v2h-2z' },
  c4: { s: 'M5 7h14v11H5zM5 11h14M12 7V3.5M12 3.5h4', f: 'M8 13h8v3H8z' },
  frag: { s: 'M12 9.5c4 0 6 2.5 6 5.5s-2.5 6-6 6-6-3-6-6 2-5.5 6-5.5ZM10 9.5V5h4v4.5M14 5h4l1 5', f: 'M9 14h2v2H9zM13 14h2v2h-2zM11 17h2v2h-2z' },
  impact: { s: 'M12 7a7 7 0 1 1 0 14 7 7 0 0 1 0-14ZM12 7V3M9 3h6', f: 'M12 10l1.3 2.7 3 .4-2.2 2 .6 3L12 16.6 9.3 18l.6-3-2.2-2 3-.4z' },
  smoke: { s: 'M9 10h6v11H9zM10.5 10V7h3v3M9 14h6', f: 'M7 6a2.5 2.5 0 0 1 2.5-3.5A3 3 0 0 1 15 3a2.3 2.3 0 0 1 2 3.5z' },
  stun: { s: 'M9.5 8h5v13h-5zM12 8V5M9.5 12h5M9.5 17h5M4 6l3 2M20 6l-3 2M3 12h3M21 12h-3M12 1.5V3' },
  emp: { s: 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17Z', f: 'M13.5 5.5 7.5 13h3.7l-1 5.5 6.3-8h-3.8z' },
  breach: { s: 'M5 4h14v16H5zM8 7h8v10H8z', f: 'M10.5 10.5h3v3h-3z' },
  hardbreach: { s: 'M4 5h16v14H4zM4 5l16 14M20 5 4 19', f: 'M9 9h6v6H9z' },
  camera: { s: 'M4 7h16v10H4zM8 20h8M12 17v3', f: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z' },
  blocker: { s: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6ZM4 20 20 4' },
  alarm: { s: 'M6 17V11a6 6 0 0 1 12 0v6M4 17h16M12 3v2M3.5 6 5 7.5M20.5 6 19 7.5', f: 'M9.5 18.5h5a2.5 2.5 0 0 1-5 0z' },
  shield: { s: 'M4 5h16v14H4zM4 14h16', f: 'M8 7.5h8v3.5H8z' },
  // ----- defenders
  jammer: { s: 'M12 13v8M8 21h8M7.5 14.5a6 6 0 0 1 0-8.5M16.5 14.5a6 6 0 0 0 0-8.5M4.5 17a10 10 0 0 1 0-13.5M19.5 17a10 10 0 0 0 0-13.5', f: 'M12 7.8a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z' },
  ads: { s: 'M5 20h14M8 20l2-6h4l2 6M12 14V9M12 6 5 3M12 6l7-3', f: 'M12 3.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z' },
  magnet: { s: 'M5 4v8a7 7 0 0 0 14 0V4h-4.5v8a2.5 2.5 0 0 1-5 0V4ZM5 8h4.5M14.5 8H19' },
  battery: { s: 'M4 7h14v11H4zM18 10h3v5h-3', f: 'M12 8 7 13.5h3.2L9.5 17l5-5.5h-3.2z' },
  claw: { s: 'M5 4c0 6 2 9 4 11M19 4c0 6-2 9-4 11M12 3v11', f: 'M7 15h10l-2.5 6h-5z' },
  needle: { s: 'M12 13a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM12 13V3M8.5 14 4 7M15.5 14 20 7', f: 'M12 15.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z' },
  tripwire: { s: 'M10 12h11M21 8v8', f: 'M3 6h7v12H3z' },
  concussion: { s: 'M12 7.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9ZM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2', f: 'M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z' },
  beartrap: { s: 'M3 14a9 9 0 0 1 18 0M3 14h18M3 14a9 5 0 0 0 18 0', f: 'M5 13.5l1.5-4 1.5 4zM9 13.5l1.5-4.5 1 4.5zM12.5 13.5l1-4.5 1.5 4.5zM16 13.5l1.5-4 1.5 4z' },
  sound: { s: 'M15 8.5a5 5 0 0 1 0 7M17.5 6a8.5 8.5 0 0 1 0 12', f: 'M4 9.5h4l5-4.5v14l-5-4.5H4z' },
  medic: { s: 'M4 4h16v16H4z', f: 'M10 7h4v3h3v4h-3v3h-4v-3H7v-4h3z' },
  spikes: { f: 'M12 3l2.2 6.5L20.5 7l-4 5.3 4.5 4.7-6.5-.8L12 22l-2.5-5.8L3 17l4.5-4.7L3.5 7l6.3 2.5z' },
  shell: { s: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16ZM12 1.5V6M12 18v4.5M1.5 12H6M18 12h4.5', f: 'M12 8l1.2 2.8L16 12l-2.8 1.2L12 16l-1.2-2.8L8 12l2.8-1.2z' },
  laser: { s: 'M12 9 5 3M12 9l7-6M12 9v12M8 21h8', f: 'M12 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6z' },
  fire: { f: 'M12.5 2c.5 4-4 6-5.5 9.5C5.5 15.5 8 21.5 12 21.5s6.8-3.5 6-8c-.4-2.2-1.7-3.5-2-5-1 .8-1.3 1.7-1.3 2.7C14 8 14 4.5 12.5 2ZM12 13c1.5 1.5 2.5 2.7 2.5 4.2a2.5 2.5 0 0 1-5 0C9.5 15.7 10.8 14.5 12 13Z' },
  gas: { s: 'M8 9h8v12H8zM10 9V6h4v3M8 13h8M8 17h8', f: 'M14 6h5V4h-5zM19 3.5h2v3h-2z' },
  mask: { s: 'M5 6c4-2.5 10-2.5 14 0 .5 6-1 10-3 12h-8c-2-2-3.5-6-3-12Z', f: 'M8 9.5l3 1v2.5H8zM16 9.5l-3 1v2.5h3zM10 16h4v4h-4z' },
  eye: { s: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16Z', f: 'M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z' },
  turret: { s: 'M4 14a8 8 0 0 1 16 0ZM4 14v4h16v-4M12 4V6', f: 'M12 8.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z' },
  decoy: { s: 'M12 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM6 20c0-5 2.5-7.5 6-7.5s6 2.5 6 7.5', f: 'M3 21h18v1.5H3z' },
  gate: { s: 'M5 21V4h14v17M5 8.5h14M5 12.5h14M5 16.5h14' },
  bug: { s: 'M9 9 6 5M15 9l3-4M8 13H3M21 13h-5M9 17l-4 3M15 17l4 3', f: 'M12 7.5c3 0 4.5 2.5 4.5 6S14.5 20 12 20s-4.5-3-4.5-6.5S9 7.5 12 7.5z' },
  panel: { s: 'M4 4h16v16H4zM4 9.3h16M4 14.7h16', f: 'M6 6h2v2H6zM16 6h2v2h-2zM6 16h2v2H6zM16 16h2v2h-2z' },
  armor: { s: 'M8 3 4 6v7c0 4 3.5 6.5 8 8.5 4.5-2 8-4.5 8-8.5V6l-4-3c-1 2.5-7 2.5-8 0Z', f: 'M8.5 10h7v5h-7z' },
  robot: { s: 'M6 8h12v10H6zM12 8V4M9 21v-3M15 21v-3', f: 'M12 2a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM8.5 11h2.5v2.5H8.5zM13 11h2.5v2.5H13z' },
  ice: { s: 'M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5' },
  // ----- attackers
  thermite: { s: 'M4 4h16v16H4zM8 4v16M16 4v16M4 12h16', f: 'M12 7l1.6 3.4L17 12l-3.4 1.6L12 17l-1.6-3.4L7 12l3.4-1.6z' },
  pellets: { f: 'M7 4a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM17 4a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM7 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM17 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM7 15a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM17 15a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z' },
  torch: { s: 'M4 8h16M4 12h16M4 16h16', f: 'M10 3h4v18h-4z' },
  cluster: { s: 'M5 3h14v6H5z', f: 'M8 11.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM16 11.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM12 16.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z' },
  flash: { s: 'M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2 19 19M19 5l-2.8 2.8M7.8 16.2 5 19', f: 'M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z' },
  air: { s: 'M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7a2.2 2.2 0 1 1-2.2 2.2' },
  launcher: { s: 'M4 16 15 5l4 4L8 20ZM12 8l4 4', f: 'M17 2.5 21.5 7 20 8.5 15.5 4z' },
  bolt: { s: 'M3 21 14 10', f: 'M21 3l-3 9-2.6-2.6L12 7z' },
  projector: { s: 'M4 20V8M20 20V8M4 8c5 3 11 3 16 0M4 14c5 3 11 3 16 0', f: 'M2 19h4v3H2zM18 19h4v3h-4z' },
  phone: { s: 'M7 2.5h10v19H7zM10.5 18.5h3', f: 'M9 5.5h6V15H9z' },
  lance: { s: 'M4 20 16 8', f: 'M21 3l-2 8-6-6zM3 17l4 4H3z' },
  bearing: { s: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16ZM12 1v6M12 17v6M1 12h6M17 12h6' },
  tank: { s: 'M3 13h18v4a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3ZM7 13V8h10v5', f: 'M11 3h2v7h-2zM6 15.5h2v2H6zM11 15.5h2v2h-2zM16 15.5h2v2h-2z' },
  door: { s: 'M6 3h12v18H6zM2 21h20', f: 'M14 11h2v3h-2z' },
  // ----- the round
  defuser: { s: 'M4 7h16v13H4zM8 7V4h8v3', f: 'M12.8 9 8.5 14.2h3l-.9 3.8 4.9-5.5h-3z' },
  skull: { f: 'M12 3c5 0 8 3 8 7.5 0 2.5-1 4-2.5 5V20h-11v-4.5C5 14.5 4 13 4 10.5 4 6 7 3 12 3ZM8.5 9.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM15.5 9.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM10.5 16.5V20h3v-3.5z' },
  other: { s: 'M12 4l8 8-8 8-8-8Z', f: 'M12 9.5l2.5 2.5-2.5 2.5L9.5 12z' },
} satisfies Record<string, Glyph>;
export type GlyphId = keyof typeof GLYPHS;

const paths = new Map<GlyphId, { s: Path2D | null; f: Path2D | null }>();
export function glyphPaths(id: GlyphId) {
  let p = paths.get(id);
  if (!p) { const g: Glyph = GLYPHS[id]; paths.set(id, p = { s: g.s ? new Path2D(g.s) : null, f: g.f ? new Path2D(g.f) : null }); }
  return p;
}

/** How a thing is drawn: a badge with its icon, a small mark (one of many, or on its way), a cloud on the floor, or
 * something that drives. */
export type Look2D = 'badge' | 'mark' | 'area' | 'drone';

const ICONS: Record<string, [GlyphId, Look2D?]> = {
  'Barbed Wire': ['wire'], Claymore: ['claymore'], 'Nitro Cell': ['c4'], 'Frag Grenade': ['frag'], 'Impact Grenade': ['impact'], 'Smoke Grenade': ['smoke'],
  'Stun Grenade': ['stun'], 'Impact EMP Grenade': ['emp'], 'EMP Grenade': ['emp'], 'Breach Charge': ['breach'], 'Hard Breach Charge': ['hardbreach'],
  'Bulletproof Camera': ['camera'], 'Observation Blocker': ['blocker'], 'Proximity Alarm': ['alarm'], 'Deployable Shield': ['shield'], 'gas pipe': ['fire', 'mark'],
  'Signal Disruptor': ['jammer'], 'Active Defense System': ['ads'], 'Mag-NET': ['magnet'], 'Shock Wire': ['battery'], 'Rtila Electroclaw': ['claw'], 'Gu Mine': ['needle'],
  'Entry Denial Device': ['tripwire'], 'Grzmot Mine': ['concussion'], 'Welcome Mat': ['beartrap'], Banshee: ['sound'], 'Kóna Station': ['medic'], 'Healing Patch': ['medic', 'mark'],
  'Razorbloom Shell': ['shell'], 'T-Bar': ['laser'], 'Volcán Canister': ['fire'], 'Volcán fire': ['fire', 'area'], 'Shumikha fire': ['fire', 'area'], 'Shumikha Grenade': ['fire', 'mark'],
  'Remote Gas Grenade': ['gas'], 'Remote Gas Grenade cloud': ['gas', 'area'], 'F-NATT Dread Mine': ['mask'], 'F-NATT Dread Mine gas': ['mask', 'area'], 'Black Eye': ['eye'], 'Evil Eye': ['turret'],
  Prisma: ['decoy'], 'Surya Gate': ['gate'], 'Kiba Barrier kunai': ['bolt', 'mark'], Pest: ['bug'], 'Kawan Hive swarm': ['bug', 'area'], 'Armor Panel': ['panel'], 'Armor Pack': ['armor'], 'Zoto Canister': ['ice'],
  'Exothermic Charge': ['thermite'], 'X-KAIROS pellet': ['pellets'], 'S.E.L.M.A.': ['torch'], 'Cluster Charge': ['cluster'], 'Cluster Charge bomblet': ['frag', 'mark'], Candela: ['flash'], 'Candela flash': ['flash', 'mark'],
  Airjab: ['air'], 'KS79 Lifeline grenade': ['launcher', 'mark'], 'Breaching Round': ['breach'], 'Trax Stingers': ['spikes'], 'Trax Stinger spike': ['spikes', 'mark'], 'R.O.U. Projector System': ['projector'],
  'Fire Bolt': ['bolt', 'mark'], 'Asphyxiating fire': ['fire', 'area'], 'Smoke Bolt': ['bolt', 'mark'], 'LV Explosive Lance': ['lance'], 'ARGUS Camera': ['eye'], 'Jegeo Payload': ['phone'], 'Kawan Hive Launcher': ['bug', 'mark'],
  'D.O.M. Panel': ['door'], 'BU-GI Auto Breacher': ['tank'], 'Decoy Shell': ['robot'], 'Sonic burst': ['sound', 'mark'], 'Impact round': ['launcher', 'mark'],
  'RCE-Ratero Charge': ['thermite', 'drone'], 'Kludge Drone': ['bearing', 'drone'], 'Yokai Drone': ['sound', 'drone'], 'Shock Drone': ['battery', 'drone'],
  drone: ['other', 'drone'], defuser: ['defuser'], breach: ['breach', 'mark'], 'death marker': ['skull', 'mark'],
};

/** Names by number, for what r6-dissect calls after its owner. */
const NAMED: [string, string][] = [
  ['Barbed Wire', 'A4F06DF2 D06C8DF6 BDCE53D1 E038E571 802D17CD 802D1979 802D1A47 B37B3462 B60DFFD0 802D1E1E 9C49BA7C 394FD305 802D1EFF B5BF231B 802D203F C519D25B'],
  ['Claymore', 'B221CDBC 971042A2 52EFC5F2 802D18C7 684B1350 A6BD6EBC 3DE4D0AC 802D170C AA8781F6 802D2080 1C8846F0 705EA90A 802D2201'],
  ['Nitro Cell', '802D17CE 0C40BA39 802D1DB0 802D1E1F 802D1E3B 802D1EB2 802D1F00 B5BD1E6F 048CF3E5 802D213F BAEE9BBC B37B333E'],
  ['Frag Grenade', '5B092B1D CA74F230 29638FBF 29638FCA C972ED77 54962046 3DE4D05B 547C44F9 DA06AF78 DA06AF6F 802D1FB9 F98524CE 802D1EF1 B5BF22F6'],
  ['Impact Grenade', '45D29481 802D1939 802D197A 394FEA0E A0D3BC7D C519D27C 802D1D5E 4220A116 B5BD1E6A F1A8B9BA 2472D7E2 88E3E4B7 1C8846EB 802D217E'],
  ['Smoke Grenade', '802D1849 52EFC5ED 802D19E2 802D1AEB 802D1B2C 802D1B7E C42A3007 802D1DE8 6BD98992 47CFCEB8 B221CDC3 3B2F8ABA FA9418A5'],
  ['Stun Grenade', '3DE4CFC9 802D1766 802D1884 684B134B 802D1B9A 802D1D31 9F2D3277 802D1FBA F98524D8 AA878202 802D1EF2 802D20BC'],
  ['Impact EMP Grenade', '5496207B 54962076 EF4B63B5 7C623C7A B5BF22F5'],
  ['Breach Charge', '802D177B 3F1BC227 802D1E75'],
  ['Hard Breach Charge', 'F50FE787 CA74F235 F50FE789 31B47900 B5BF22F7 471BBA9F 1D5B8C10 C42A301D'],
  ['Bulletproof Camera', 'BDCE53CC 802D1903 0C40BB20 A42DDD5C 802D1C50 E87D47A5 802D1CFA 0C40BBB6 B5BF231C'],
  ['Observation Blocker', 'C519D199 BFAA47F8 C519D19E B564EDA8 C519D176'],
  ['Proximity Alarm', 'C519D219 6AB189D0 6AB189D4 394F2609 B5BD1E74 FA941F9B C519D214 48EB8ECE 6AB189D8'],
  ['Armor Pack', '802D1F7A'], ['Remote Gas Grenade', '0FF31179'], ['Candela', '2B390A2E'], ['Candela flash', '0377EAA9'], ['Shumikha Grenade', '38C98A53'], ['S.E.L.M.A.', '6B9CE245'],
  ['Fire Bolt', '38C91A9F'], ['Smoke Bolt', '38C9219E'], ['Asphyxiating fire', '3D8472E8'], ['LV Explosive Lance', '52EDC335'], ['ARGUS Camera', '38C9928C'], ['Airjab', '3FD30BBC'],
  ['Jegeo Payload', '684BE3F9'], ['Kawan Hive Launcher', 'A6BD7FC1 A6BEE650'], ['Impact round', '52EDB0E3'], ['Trax Stingers', '50FB6C54'], ['R.O.U. Projector System', 'A0ADFF93 E038278D'],
  ['D.O.M. Panel', '75F5EF33 75F5EF2E DC392A4E'], ['Decoy Shell', '2472B3A5'], ['Sonic burst', '0C11B12D'],
  ['RCE-Ratero Charge', '684B14E2'], ['Kludge Drone', '52EFCB10'], ['Yokai Drone', '802D1A12'], ['Shock Drone', '802D20F9'],
];
const BY_ASSET = new Map(NAMED.flatMap(([name, list]) => list.split(' ').map((a) => [a, name] as const)));
/** What operators wear or carry in their hands: the replay lists it where they spawned, and it is never set down. */
const WORN = new Set(('E978FB6C 1DE0BEB4 802D1BDB E97A116D 802D170A 9F2FB152 363A2832 3FBE5216 802D21B4 E7D38DF9 4AE7772E C4EE826E 802D1DE5 F059B412 CB4038CF 3DE66209 E0382770 4ADB4F87 8DB0C343').split(' '));

/** The items every operator can bring, for numbers not seen yet: what the owner was setting down or throwing then. */
const COMMON = new Set(['Barbed Wire', 'Claymore', 'Nitro Cell', 'Frag Grenade', 'Impact Grenade', 'Smoke Grenade', 'Stun Grenade', 'Impact EMP Grenade', 'Breach Charge', 'Hard Breach Charge',
  'Bulletproof Camera', 'Observation Blocker', 'Proximity Alarm', 'Deployable Shield']);

/** The name of something the replay lists, or null when it is only worn. `doing`: the item its owner was using then.
 * Dokkaebi's phone and some others are listed twice, once worn (kind 146) at the start of the round. */
export function gadgetName(type: string, asset: string | undefined, kind: number | undefined, doing: string | undefined): string | null {
  if (asset && (WORN.has(asset) || (asset === '684BE3F9' && kind === 146))) return null;
  const own = asset ? BY_ASSET.get(asset) : undefined;
  if (own) return own;
  return / gadget$/u.test(type) && doing && COMMON.has(doing) ? doing : type;
}
export const isCommon = (name: string) => COMMON.has(name);
export function iconOf(name: string): { glyph: GlyphId; look: Look2D } {
  const [glyph, look] = ICONS[name] ?? (/drone/iu.test(name) ? ['other', 'drone'] : / effect$/u.test(name) ? ['other', 'mark'] : ['other']) as [GlyphId, Look2D?];
  return { glyph, look: look ?? 'badge' };
}
