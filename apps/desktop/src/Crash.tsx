// What shows instead of a screen that broke: what happened, a way on, and details to copy into a report. Without it an
// error while drawing leaves an empty window.
import { Component, type ReactNode } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { copyText } from './clipboard';
import { t } from './i18n';
import { WEB } from './platform';

type State = { kind: 'fine' } | { kind: 'broken'; details: string; copied: boolean };

/** `where` names the part of the app for the report; a new `key` starts it afresh. */
export class Crash extends Component<{ where: string; children: ReactNode }, State> {
  state: State = { kind: 'fine' };
  static getDerivedStateFromError(e: unknown): State {
    return { kind: 'broken', details: e instanceof Error ? e.stack ?? e.message : String(e), copied: false };
  }
  private copy = async () => {
    if (this.state.kind !== 'broken') return;
    const { details } = this.state;
    const version = await getVersion().catch(() => '?');
    await copyText(`R6 Replay ${version}${WEB ? ' (web)' : ''}, ${this.props.where}\n${navigator.userAgent}\n\n${details}`);
    this.setState({ kind: 'broken', details, copied: true });
  };
  render() {
    const s = this.state;
    if (s.kind === 'fine') return this.props.children;
    return <div className="page crash" role="alert">
      <h1>{t('This screen stopped working')}</h1>
      <p>{t('Your matches are safe. Reload the app, or open another screen. If it happens again, please report it with the details.')}</p>
      <div className="actions">
        <button className="primary" onClick={() => location.reload()}>{t('Reload')}</button>
        <button className="ghost" onClick={() => void this.copy()}>{t(s.copied ? 'Copied' : 'Copy the details')}</button>
        <button className="ghost" onClick={() => void openUrl('https://github.com/nicktstewart/r6replay/issues')}>{t('Report a problem')}</button>
      </div>
      <details><summary>{t('Details')}</summary><pre>{s.details}</pre></details>
    </div>;
  }
}
