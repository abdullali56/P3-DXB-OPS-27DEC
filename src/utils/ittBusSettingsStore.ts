/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared ITT Bus control settings (rush limits, congestion window).
 * The server is the source of truth.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { DEFAULT_ITT_BUS_THRESHOLDS, type IttBusThresholds } from './ittBusMetrics';

let settings: IttBusThresholds = { ...DEFAULT_ITT_BUS_THRESHOLDS };
let loaded = false;
let loading = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function normalize(raw: unknown): IttBusThresholds {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown, fb: number | null): number | null => {
    const n = Number(v);
    return v !== null && v !== undefined && v !== '' && Number.isInteger(n) ? n : fb;
  };
  const rawGrace = int(r.overdueGraceMinutes, DEFAULT_ITT_BUS_THRESHOLDS.overdueGraceMinutes) ?? DEFAULT_ITT_BUS_THRESHOLDS.overdueGraceMinutes;
  const overdueGraceMinutes = rawGrace >= 0 && rawGrace <= 240 ? rawGrace : DEFAULT_ITT_BUS_THRESHOLDS.overdueGraceMinutes;
  return {
    rushWarningMinutes: int(r.rushWarningMinutes, null),
    rushCriticalMinutes: int(r.rushCriticalMinutes, null),
    congestionWindowMinutes: int(r.congestionWindowMinutes, DEFAULT_ITT_BUS_THRESHOLDS.congestionWindowMinutes) ?? DEFAULT_ITT_BUS_THRESHOLDS.congestionWindowMinutes,
    overdueGraceMinutes,
  };
}

export function getIttBusSettingsSnapshot(): IttBusThresholds {
  return settings;
}

export function isIttBusSettingsLoaded(): boolean {
  return loaded;
}

export async function refreshIttBusSettings(): Promise<void> {
  if (typeof fetch === 'undefined') return;
  try {
    const res = await fetch('/api/itt-bus/settings', { headers: { 'Cache-Control': 'no-store' } });
    if (!res.ok) return;
    const payload = await res.json();
    if (payload?.settings) {
      settings = normalize(payload.settings);
      loaded = true;
      emit();
    }
  } catch {
    // Keep the current values; the next subscribe or update retries.
  } finally {
    loading = false;
  }
}

function ensureLoaded() {
  if (loaded || loading) return;
  loading = true;
  void refreshIttBusSettings();
}

export async function saveIttBusSettings(
  operatorId: string,
  next: IttBusThresholds,
): Promise<{ ok: boolean; settings?: IttBusThresholds; error?: string }> {
  try {
    const res = await fetch('/api/itt-bus/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-operator-id': operatorId },
      body: JSON.stringify(next),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: payload?.error || 'Could not save settings.' };
    settings = normalize(payload.settings || next);
    loaded = true;
    emit();
    return { ok: true, settings };
  } catch {
    return { ok: false, error: 'Could not save settings. Check the connection and try again.' };
  }
}

export function useIttBusSettings(): { settings: IttBusThresholds; loaded: boolean } {
  const subscribe = useCallback((cb: () => void) => {
    listeners.add(cb);
    ensureLoaded();
    return () => {
      listeners.delete(cb);
    };
  }, []);
  const getSettings = useCallback(() => settings, []);
  const getLoaded = useCallback(() => loaded, []);
  const currentSettings = useSyncExternalStore(subscribe, getSettings, getSettings);
  const currentLoaded = useSyncExternalStore(subscribe, getLoaded, getLoaded);
  return { settings: currentSettings, loaded: currentLoaded };
}
