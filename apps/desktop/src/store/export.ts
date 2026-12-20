// The stats export as files: an Excel workbook (Overview, Core, Advanced, Rounds, Rounds advanced, About) or a .zip of
// CSV files, from the tables of store/stats.ts. docs/STATS.md describes both.
import { t } from '../i18n';
import { buildTables, jstText, players, STATS_VERSION, type ExportInput, type Table } from './stats';
import { colName, csv, xlsx, zip, type Sheet } from './sheets';

export type ExportFormat = 'xlsx' | 'csv';
export type ExportFile = { name: string; blob: Blob; rows: number };

const sheetOf = (tb: Table, freeze = 3): Sheet => ({ name: tb.name, columns: tb.columns.map((c) => ({ key: c.key, fmt: c.fmt })), rows: tb.rows, freeze, filter: true });

/** Overview: one row per player (and one for all the user's own accounts), every number a formula over the Core
 * sheet. Counts are SUMIFS by profile ID, ratios come from those sums, the rating is weighted by rounds (rating_x_rounds). Plain
 * formulas that Excel (2010 and later) and Google Sheets both calculate. */
function overview(core: Table): Sheet {
  const letter = (k: string) => { const i = core.columns.findIndex((c) => c.key === k); if (i < 0) throw new Error(`no column ${k}`); return colName(i); };
  const whole = (k: string) => `Core!$${letter(k)}:$${letter(k)}`;
  const cols: { key: string; fmt: Sheet['columns'][number]['fmt']; f?: (r: number, crit: [string, string], at: (k: string) => string) => string }[] = [];
  const S = (key: string) => cols.push({ key, fmt: 'int', f: (_r, [ck, cv]) => `SUMIFS(${whole(key)},${whole(ck)},${cv})` });
  const R = (key: string, fmt: 'pct' | 'dec', num: string, den: string) => cols.push({ key, fmt, f: (_r, _c, at) => `IFERROR(${at(num)}/${at(den)},"")` });
  cols.push({ key: 'player', fmt: 'text' }, { key: 'profile_id', fmt: 'text' });
  S('maps'); S('rounds');
  cols.push({ key: 'rating', fmt: 'dec', f: (_r, [ck, cv], at) => `IFERROR(SUMIFS(${whole('rating_x_rounds')},${whole(ck)},${cv})/${at('rounds')},"")` });
  S('kills'); S('deaths');
  cols.push({ key: 'kd_diff', fmt: 'int', f: (_r, _c, at) => `${at('kills')}-${at('deaths')}` });
  R('kd', 'dec', 'kills', 'deaths');
  S('opening_kills'); S('opening_deaths');
  cols.push({ key: 'entry_diff', fmt: 'int', f: (_r, _c, at) => `${at('opening_kills')}-${at('opening_deaths')}` });
  S('kost_rounds'); R('kost', 'pct', 'kost_rounds', 'rounds');
  R('kpr', 'dec', 'kills', 'rounds');
  S('survived_rounds'); R('srv', 'pct', 'survived_rounds', 'rounds');
  S('clutches_won'); S('plants'); S('disables');
  S('headshots'); R('hs_pct', 'pct', 'headshots', 'kills');

  const list = players(core);
  const rows: Sheet['rows'] = [];
  const add = (name: string, id: string, crit: [string, string]) => {
    const r = rows.length + 2;
    const at = (k: string) => `${colName(cols.findIndex((c) => c.key === k))}${r}`;
    rows.push(cols.map((c) => (c.f ? { f: c.f(r, crit, at) } : c.key === 'player' ? name : id)));
  };
  if (list.some((p) => p.own)) add(t('All your accounts'), '', ['own_account', '1']);
  for (const p of list) add(p.u, p.p, ['profile_id', `$B${rows.length + 2}`]);
  return { name: 'Overview', columns: cols.map(({ key, fmt }) => ({ key, fmt })), rows, freeze: 1, filter: true };
}

/** the row of the About sheet's column table header */
const ABOUT_TABLE = 9;

function about(tables: Table[], info: { version: string; matches: number; what: string }): Sheet {
  const GROUP = { id: t('Identifying'), core: t('Core'), advanced: t('Advanced') };
  const rows: Sheet['rows'] = [
    [t('r6replay stats export'), null, null, null, null],
    [t('App'), `r6replay ${info.version}`],
    [t('Exported'), `${jstText(Date.now())} JST`],
    [t('Matches'), info.what],
    [t('Columns version'), STATS_VERSION],
    [t('Core and advanced'), t('Core stats are the ones SiegeGG shows in its player stats (Rating, KD, Entry, KOST, KPR, SRV, 1vX, Plants, Disable, HS%, operators). Every other stat is advanced and has its own sheet.')],
    [t('Combining'), t('Every ratio has its counts next to it: add up the counts over matches and divide again, never average the ratios. Use profile_id to match players. Overview adds up the Core sheet with SUMIFS; rows pasted under Core are counted too. The guide: docs/STATS.md in the r6replay repository.')],
    [t('Times'), t('played_at_jst is the time the match began in Japan time (JST).')],
    [],
    [{ h: t('Sheet') }, { h: t('Column') }, { h: t('Group') }, { h: 'SiegeGG' }, { h: t('Meaning') }],
    ['Overview', '…', '', '', t('One row per player of the Core sheet (and one for all your accounts): sums of Core by profile_id, ratios from those sums, the rating from rating_x_rounds ÷ rounds. Add a row for a player by copying a row and changing its profile_id.')],
  ];
  for (const tb of tables) for (const c of tb.columns) rows.push([tb.name, c.key, GROUP[c.group], c.siegegg ?? '', t(c.desc)]);
  return { name: 'About', columns: ['sheet', 'column', 'group', 'siegegg', 'meaning'].map((key) => ({ key, fmt: 'text' as const })), rows, plain: true, widths: [18, 28, 12, 28, 110] };
}

/** The export's file name: r6replay-stats-<what>-<YYYYMMDD-HHMM JST>.<ext> */
export function exportName(what: string, ext: string): string {
  const stamp = jstText(Date.now()).replace(/[-:]/g, '').replace(' ', '-');
  const slug = what.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-|-$/gu, '').slice(0, 40);
  return `r6replay-stats-${slug ? `${slug}-` : ''}${stamp}.${ext}`;
}

/** Builds the export. `what` names the matches (e.g. "12 matches, Ranked, Bank") for the About sheet. */
export async function buildExport(inputs: ExportInput[], opts: { own: Set<string>; rounds: boolean; format: ExportFormat; version: string; what: string; name: string }): Promise<ExportFile> {
  const tb = buildTables(inputs, opts.own, opts.rounds);
  const tables = [tb.core, tb.advanced, tb.rounds, tb.roundsAdvanced].filter((x): x is Table => !!x);
  const matches = inputs.reduce((s, x) => s + x.matches.length, 0);
  const ab = about(tables, { version: opts.version, matches, what: opts.what });
  const rows = tables.reduce((s, x) => s + x.rows.length, 0);
  if (opts.format === 'xlsx') {
    const blob = await xlsx([overview(tb.core), ...tables.map((x) => sheetOf(x)), ab], { title: t('r6replay stats export'), app: `r6replay ${opts.version}` });
    return { name: `${opts.name}.xlsx`, blob, rows };
  }
  const blob = await zip([
    ...tables.map((x) => ({ name: `${opts.name}-${x.file}.csv`, data: csv(sheetOf(x)) })),
    { name: `${opts.name}-about.csv`, data: csv({ ...ab, rows: ab.rows.slice(ABOUT_TABLE + 2) }) },
    { name: `${opts.name}-README.txt`, data: `\uFEFF${ab.rows.slice(0, ABOUT_TABLE - 1).map((r) => r.filter((v) => v !== null && v !== undefined).join(': ')).join('\r\n')}\r\n` },
  ]);
  return { name: `${opts.name}.zip`, blob, rows };
}
