// Browser preview stand-ins for the Tauri plugins (see core.ts).
export const getVersion = async () => '0.4.0-preview';
export const getIdentifier = async () => 'com.r6replay.preview';
export const check = async () => null;
export const relaunch = async () => {};
export const open = async () => null;
export const ask = async (msg: string) => window.confirm(msg);
export const message = async (msg: string) => { window.alert(msg); };
export const listen = async () => () => {};
export const isPermissionGranted = async () => false;
export const requestPermission = async () => 'denied';
export const sendNotification = (o: unknown) => console.info('notification', o);
export const enable = async () => {};
export const disable = async () => {};
export const isEnabled = async () => false;
export const openUrl = async (u: string) => { window.open(u, '_blank'); };
export const getCurrentWindow = () => ({ hide: async () => {}, show: async () => {}, setFocus: async () => {}, onCloseRequested: async () => () => {} });
