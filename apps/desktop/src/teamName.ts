import { t } from './i18n';
import { cleanName } from './viewer/model';

/** A team's name to show. The game writes YOUR TEAM and ENEMY TEAM when the teams have no name of their own. */
export const teamName = (n: string | null | undefined) => {
  const c = cleanName(n);
  return c === 'YOUR TEAM' ? t('Your team') : c === 'ENEMY TEAM' ? t('Enemy team') : c;
};
