import { setLang } from './i18n';
import { lang, t } from './i18n';

const LANGS = [['en', 'English'], ['ja', '日本語']] as const;
/** English / 日本語. Switching reloads the window: wait while a job runs (its live log would be lost from view). */
export function LangPicker({ busy = false, className = 'lang-pick' }: { busy?: boolean; className?: string }) {
  return <select className={className} value={lang} disabled={busy} aria-label="Language / 言語"
    title={busy ? t('Wait for the running jobs to finish first.') : 'Language / 言語'} onChange={e => setLang(e.target.value as 'en' | 'ja')}>
    {LANGS.map(([v, label]) => <option key={v} value={v} lang={v}>{label}</option>)}
  </select>;
}
