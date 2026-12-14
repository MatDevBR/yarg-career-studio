import type { YcsApi } from '../../shared/ipc';

declare global {
  interface Window {
    ycs: YcsApi;
  }
}

export const api: YcsApi = window.ycs;
