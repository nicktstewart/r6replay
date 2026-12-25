// "Ask your AI": the player's habits as one text for ChatGPT, Claude or Gemini (store/aiExport.ts), copied or saved.
// The app sends nothing itself: the player pastes it where they want.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { openUrl } from '@tauri-apps/plugin-opener';
import { copyText } from './clipboard';
import { saveFile } from './ExportStats';
import { getLang, t } from './i18n';
import { aiText, type AiInput } from './store/aiExport';
import { Icon } from './ui';
import './export.css';

type Done = { kind: 'none' } | { kind: 'copied' } | { kind: 'saved' } | { kind: 'failed'; error: string };
const CHATS = [['ChatGPT', 'https://chatgpt.com/'], ['Claude', 'https://claude.ai/new'], ['Gemini', 'https://gemini.google.com/app']] as const;

export function AskAiButton({ input, className = 'ghost' }: { input: () => Omit<AiInput, 'language'>; className?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className={className} onClick={() => setOpen(true)} title={t('Your numbers as a text for ChatGPT, Claude or Gemini')}><Icon name="bolt" size={16} />{t('Ask your AI')}</button>
    {open && createPortal(<Dialog input={input} onClose={() => setOpen(false)} />, document.body)}
  </>;
}

function Dialog({ input, onClose }: { input: () => Omit<AiInput, 'language'>; onClose: () => void }) {
  // made once, when the dialog opens: a match that arrives meanwhile does not change what is being copied
  const [text] = useState(() => aiText({ ...input(), language: getLang() === 'ja' ? 'Japanese' : 'English' }));
  const [done, setDone] = useState<Done>({ kind: 'none' });
  const name = useMemo(() => `r6-habits-${new Date().toISOString().slice(0, 10)}.md`, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  const failed = (e: unknown) => setDone({ kind: 'failed', error: e instanceof Error ? e.message : String(e) });
  const copy = () => copyText(text).then(() => setDone({ kind: 'copied' }), () => failed(t('Copying was not allowed. Use “Save as a file” and drop the file into the chat.')));
  const save = () => saveFile(name, { type: 'text/markdown', ext: '.md', label: 'Text file' }, async () => ({ name, blob: new Blob([text], { type: 'text/markdown' }) }))
    .then((f) => { if (f) setDone({ kind: 'saved' }); }, failed);

  return <div className="palette-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="palette export-dialog" role="dialog" aria-modal="true" aria-labelledby="askai-title">
      <div className="export-head">
        <h2 id="askai-title">{t('Talk about your habits with an AI')}</h2>
        <button className="icon-btn" aria-label={t('Close')} onClick={onClose}><Icon name="x" size={16} /></button>
      </div>
      <p>{t('This is one text with your habits, how you die, and your maps and operators, against your lobbies. It explains every number, so any AI chat can coach you from it. It is short enough for the free version of ChatGPT.')}</p>
      <ol className="askai-steps">
        <li><button className="primary" onClick={() => void copy()}><Icon name={done.kind === 'copied' ? 'check' : 'copy'} size={16} />{t(done.kind === 'copied' ? 'Copied' : 'Copy the text')}</button></li>
        <li>{t('Open a chat:')} {CHATS.map(([label, url]) => <button key={label} className="ghost" onClick={() => void openUrl(url)}>{label}</button>)}</li>
        <li>{t('Paste it, send it, and ask away. For example: “What should I practise this week?”')}</li>
      </ol>
      <details className="askai-text"><summary>{t('See the text')}</summary><pre>{text}</pre></details>
      {done.kind === 'failed' && <p className="error">{done.error}</p>}
      <div className="export-foot">
        <span className="muted small">{t('No player names or account IDs are in it. The app sends nothing: what you paste goes to the company behind that chat.')}</span>
        <button className="ghost" onClick={() => void save()}>{t(done.kind === 'saved' ? 'Saved' : 'Save as a file')}</button>
      </div>
    </div>
  </div>;
}
