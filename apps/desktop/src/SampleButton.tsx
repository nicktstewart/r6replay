// Opens the sample match (store/sample.ts), on the screens a new user sees before their first match.
import type { Ctx } from './App';
import { t } from './i18n';
import { useIndex } from './store/library';
import { Icon } from './ui';

export function SampleButton({ ctx }: { ctx: Ctx }) {
  const m = useIndex('sample')?.matches[0];
  if (!m) return null;
  return <button className="ghost" onClick={() => ctx.go('match', { match: { space: 'sample', key: m.key } })}><Icon name="play" size={15} />{t('Look around in a sample match: {title}', { title: m.title ?? '' })}</button>;
}
