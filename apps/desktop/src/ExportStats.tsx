// The stats export dialog (docs/STATS.md): the matches shown, as an Excel workbook or a .zip of CSV files. The desktop
// app asks where to save (the webview's own save dialog); the web app downloads the file like any site.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { getVersion } from '@tauri-apps/api/app';
import { t } from './i18n';
import { WEB } from './platform';
import type { ExportFormat } from './store/export';
import type { MatchEntry, Space } from './store/library';
import { useProfiles } from './store/profiles';
import { EXPORT, type ExportState } from './states';
import { useMachine } from './useMachine';
import { Icon } from './ui';
import './export.css';

const MIME: Record<ExportFormat, { type: string; ext: string; label: string }> = {
  xlsx: { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: '.xlsx', label: 'Excel workbook' },
  csv: { type: 'application/zip', ext: '.zip', label: 'CSV files (.zip)' },
};

type SaveHandle = { createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> };
type Picker = (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<SaveHandle>;

/** Saves a file built after the user picked where it goes. Desktop: the save dialog (File System Access, in WebView2),
 * so the user chooses the folder; web, or where there is no such dialog: a normal download. Returns false when the
 * user cancelled. */
export async function saveFile<F extends { name: string; blob: Blob }>(name: string, type: { type: string; ext: string; label: string }, build: () => Promise<F>): Promise<F | null> {
  const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;
  if (!WEB && picker) {
    let handle: SaveHandle | null = null;
    try {
      handle = await picker({ suggestedName: name, types: [{ description: t(type.label), accept: { [type.type]: [type.ext] } }] });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null;
      handle = null; // no dialog here: download instead
    }
    if (handle) {
      const file = await build();
      const w = await handle.createWritable();
      await w.write(file.blob);
      await w.close();
      return file;
    }
  }
  const file = await build();
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement('a');
  a.href = url; a.download = file.name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return file;
}

/** A button that opens the export dialog for these matches. `what` names them for the file (e.g. a map, "matches"). */
export function ExportButton({ space, matches, what, label, className = 'ghost' }: { space: Space; matches: MatchEntry[]; what: string; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className={className} onClick={() => setOpen(true)} disabled={!matches.length} title={t('Export stats as Excel or CSV')}>
      <Icon name="import" size={16} />{label ?? t('Export stats')}
    </button>
    {open && createPortal(<ExportDialog space={space} matches={matches} what={what} onClose={() => setOpen(false)} />, document.body)}
  </>;
}

function ExportDialog({ space, matches, what, onClose }: { space: Space; matches: MatchEntry[]; what: string; onClose: () => void }) {
  const people = useProfiles();
  const [format, setFormat] = useState<ExportFormat>('xlsx');
  const [rounds, setRounds] = useState(true);
  const file = useMachine<ExportState>('export', EXPORT, { kind: 'ready' }), state = file.state, busy = state.kind === 'writing';
  const [version, setVersion] = useState('');
  useEffect(() => { void getVersion().then(setVersion, () => setVersion('')); }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose, busy]);
  // the user's accounts: their person (the one marked as them, else the first), as the rest of the app takes it
  const own = useMemo(() => new Set((people.find((p) => p.me) ?? people[0])?.accounts ?? []), [people]);
  const counts = useMemo(() => {
    let rows = 0, roundRows = 0;
    for (const m of matches) {
      const ps = new Set<string>();
      for (const r of m.rounds) { roundRows += r.facts.players.length; for (const p of r.facts.players) ps.add(p.p); }
      rows += ps.size;
    }
    return { rows, roundRows };
  }, [matches]);

  async function run() {
    if (!file.to({ kind: 'writing' })) return;
    try {
      // the writers load on first use, so they cost the app's start nothing
      const { buildExport, exportName } = await import('./store/export');
      const base = exportName(what, '').replace(/\.$/u, '');
      const saved = await saveFile(`${base}${MIME[format].ext}`, MIME[format], () => buildExport([{ space, matches }], {
        own: space === 'mine' ? own : new Set(), rounds, format, version, name: base,
        what: `${matches.length === 1 ? t('1 match') : t('{n} matches', { n: matches.length })} · ${what}`,
      }));
      file.to(saved ? { kind: 'saved', name: saved.name } : { kind: 'ready' });
    } catch (e) { file.to({ kind: 'failed', error: String((e as Error).message ?? e) }); }
  }

  return <div className="palette-back" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className="palette export-dialog" role="dialog" aria-modal="true" aria-labelledby="export-title">
      <div className="export-head">
        <h2 id="export-title">{t('Export stats')}</h2>
        <button className="icon-btn" aria-label={t('Close')} onClick={onClose} disabled={busy}><Icon name="x" size={16} /></button>
      </div>
      <p className="muted small">{matches.length === 1 ? t('1 match') : t('{n} matches', { n: matches.length })} · {t('{n} player rows', { n: counts.rows })}{rounds ? ` · ${t('{n} round rows', { n: counts.roundRows })}` : ''}</p>
      <p className="small">{t('Core stats (the ones SiegeGG shows: rating, K-D, entry, KOST, KPR, survival, 1vX, plants, headshots) and advanced stats go on separate sheets, one row per player per match, with the counts behind every ratio. Stack several exports and add them up in Excel or Google Sheets.')}</p>
      <fieldset className="export-opts">
        <legend className="small muted">{t('Format')}</legend>
        {(['xlsx', 'csv'] as const).map((f) => <label key={f} className={`export-opt ${format === f ? 'on' : ''}`}>
          <input type="radio" name="export-format" checked={format === f} onChange={() => setFormat(f)} />
          <span><b>{t(MIME[f].label)}</b><small className="muted">{f === 'xlsx'
            ? t('One file: an Overview with formulas, Core, Advanced, round-by-round sheets and About. Opens in Excel and Google Sheets.')
            : t('One .csv per sheet (UTF-8) in a .zip, for other tools or to paste under an existing sheet.')}</small></span>
        </label>)}
        <label className="export-check"><input type="checkbox" checked={rounds} onChange={(e) => setRounds(e.target.checked)} />
          <span>{t('Round-by-round sheets')} <small className="muted">{t('one row per player per round')}</small></span></label>
      </fieldset>
      {state.kind === 'failed' && <p className="error">{state.error}</p>}
      {state.kind === 'saved' && <p className="ok small">{WEB ? t('Downloaded {name}', { name: state.name }) : t('Saved {name}', { name: state.name })}</p>}
      <div className="export-foot">
        <span className="muted small">{t('Made on this computer. Nothing is uploaded.')}</span>
        <button className="ghost" onClick={onClose} disabled={busy}>{state.kind === 'saved' ? t('Close') : t('Cancel')}</button>
        <button className="primary" onClick={() => void run()} disabled={busy || !matches.length}>{busy ? t('Exporting…') : t('Export')}</button>
      </div>
    </div>
  </div>;
}
