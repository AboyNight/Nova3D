import type { NovaApi } from '../preload/preload';

declare global {
  interface Window {
    nova?: NovaApi;
  }
}

export {};
