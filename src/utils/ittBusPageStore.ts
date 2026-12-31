import { useSyncExternalStore } from 'react';

export type IttBusPage = 'operations' | 'history' | 'routes';
export const DEFAULT_ITT_BUS_PAGE: IttBusPage = 'operations';
/** Visible tabs. Routes live behind the Settings icon in the header. */
export const ITT_BUS_PAGES: { id: IttBusPage; label: string }[] = [
  { id: 'operations', label: 'Board' },
  { id: 'history', label: 'History' },
];

export interface IttBusPageRequest {
  page: IttBusPage;
  seq: number;
}

let pending: IttBusPageRequest | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

export function requestIttBusPage(page: IttBusPage | 'dispatch'): void {
  pending = { page: page === 'dispatch' ? 'operations' : page, seq: ++seq };
  notify();
}

export function peekIttBusPageRequest(): IttBusPageRequest | null {
  return pending;
}

export function takeIttBusPageRequest(): IttBusPage | null {
  if (!pending) return null;
  const { page } = pending;
  pending = null;
  notify();
  return page;
}

export function subscribeIttBusPageRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useIttBusPageRequest(): IttBusPageRequest | null {
  return useSyncExternalStore(
    subscribeIttBusPageRequest,
    () => pending,
    () => null,
  );
}
