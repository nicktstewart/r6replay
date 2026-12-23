import { t } from './i18n';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';

// App data files (profiles.json and the like) in the app's data folder, read and written by the Rust backend.
export const api = {
  readData: (name: string) => invoke<string | null>('read_data_file', { name }),
  writeData: (name: string, contents: string) => invoke<void>('write_data_file', { name, contents }),
};

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { value?: T; error?: string; reload: () => void; loading: boolean } {
  const [state, setState] = useState<{ value?: T; error?: string; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState(s => ({ ...s, loading: true }));
    fn().then(value => live && setState({ value, loading: false }), e => live && setState({ error: String(e), loading: false }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { ...state, reload: () => setTick(t => t + 1) };
}
export function ago(seconds: number): string {
  const d = Date.now() / 1000 - seconds;
  if (d < 90) return t('just now');
  if (d < 5400) return t('{n} min ago', { n: Math.round(d / 60) });
  if (d < 86400) return t('{n} h ago', { n: Math.round(d / 3600) });
  // by the calendar, as people count days
  const day = (ms: number) => new Date(ms).setHours(0, 0, 0, 0), days = Math.round((day(Date.now()) - day(seconds * 1000)) / 86400000);
  return days < 2 ? t('yesterday') : t('{n} days ago', { n: days });
}
