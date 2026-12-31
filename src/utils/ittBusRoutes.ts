/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus route and schedule helpers: types, GST clock math and validation.
 * Times are HH:mm GST. Empty times and null numbers mean "not configured".
 * Nothing here invents a schedule: a route with no verified schedule has no
 * next departure.
 */
export interface IttBusRouteConfig {
  id: string;
  name: string;
  colorName: string;
  from: string;
  to: string;
  frequencyMinutes: number | null;
  firstDeparture: string;
  lastDeparture: string;
  durationMinutes: number | null;
  active: boolean;
  verified: boolean;
}

export const ITT_BUS_ROUTE_COLORS = ['Orange', 'Green', 'Brown', 'Purple', 'Red', 'Sky Blue'];

/** Reference routes from the July 2023 workbook. Schedule populated and verified. */
export const ITT_BUS_ROUTE_SEED: IttBusRouteConfig[] = [
  { id: 'cc-ca', name: 'CC to CA', colorName: 'Orange', from: 'CC', to: 'CA', frequencyMinutes: 8, firstDeparture: '00:10', lastDeparture: '23:46', durationMinutes: 26, active: true, verified: true },
  { id: 't2-cbq', name: 'T2 to CB Q', colorName: 'Green', from: 'T2', to: 'CB Q', frequencyMinutes: 15, firstDeparture: '00:10', lastDeparture: '23:50', durationMinutes: 50, active: true, verified: true },
  { id: 'cd-cbq', name: 'CD to CB Q', colorName: 'Brown', from: 'CD', to: 'CB Q', frequencyMinutes: 20, firstDeparture: '00:00', lastDeparture: '23:35', durationMinutes: 20, active: true, verified: true },
  { id: 't2-cc', name: 'T2 to CC', colorName: 'Purple', from: 'T2', to: 'CC', frequencyMinutes: 21, firstDeparture: '00:05', lastDeparture: '23:44', durationMinutes: 44, active: true, verified: true },
  { id: 'ca-t2', name: 'CA to T2', colorName: 'Red', from: 'CA', to: 'T2', frequencyMinutes: 35, firstDeparture: '00:00', lastDeparture: '23:55', durationMinutes: 70, active: true, verified: true },
  { id: 't2-cd', name: 'T2 to CD', colorName: 'Sky Blue', from: 'T2', to: 'CD', frequencyMinutes: 40, firstDeparture: '00:10', lastDeparture: '23:30', durationMinutes: 32, active: true, verified: true },
];

const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** HH:mm to minutes after midnight (0..1439), or null when the text is not a valid time. */
export function parseGstHm(value: string): number | null {
  const v = String(value || '').trim();
  if (!HM_RE.test(v)) return null;
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
}

/** Minutes after midnight to HH:mm, wrapping at 24 hours. */
export function formatGstHm(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Minutes from nowGstHm to targetHm, 0..1439. The same minute gives 0. */
export function minutesUntil(nowGstHm: string, targetHm: string): number {
  const now = parseGstHm(nowGstHm);
  const target = parseGstHm(targetHm);
  if (now === null || target === null) return 0;
  return (target - now + 1440) % 1440;
}

/**
 * Next departure on the frequency grid from firstDeparture, or null.
 * Returns null when the route is inactive, unverified, has no frequency, has
 * missing times, or the current time is outside firstDeparture..lastDeparture.
 * A window that wraps past midnight (last < first) is supported.
 */
export function nextIttBusDeparture(route: IttBusRouteConfig, nowGstHm: string): string | null {
  if (!route || !route.active || !route.verified) return null;
  if (route.frequencyMinutes === null || route.frequencyMinutes === undefined) return null;
  const freq = Number(route.frequencyMinutes);
  if (!Number.isInteger(freq) || freq <= 0) return null;
  const first = parseGstHm(route.firstDeparture);
  const last = parseGstHm(route.lastDeparture);
  const now = parseGstHm(nowGstHm);
  if (first === null || last === null || now === null) return null;

  const wraps = last < first;
  const inWindow = wraps ? now >= first || now <= last : now >= first && now <= last;
  if (!inWindow) return null;

  const windowLength = wraps ? last + 1440 - first : last - first;
  const elapsed = (now - first + 1440) % 1440;
  const offset = Math.ceil(elapsed / freq) * freq;
  if (offset > windowLength) return null;
  return formatGstHm(first + offset);
}

export type IttBusRoutesValidation =
  | { ok: true; routes: IttBusRouteConfig[] }
  | { ok: false; error: string };

/** Server-side validation for PUT /api/itt-bus/routes. */
export function validateIttBusRoutes(input: unknown): IttBusRoutesValidation {
  if (!Array.isArray(input)) return { ok: false, error: 'Routes must be a list.' };
  if (input.length > 100) return { ok: false, error: 'Too many routes.' };
  const seen = new Set<string>();
  const routes: IttBusRouteConfig[] = [];
  for (let i = 0; i < input.length; i++) {
    const r: any = input[i] || {};
    const label = `Route ${i + 1}`;
    const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const id = text(r.id, 60);
    const name = text(r.name, 80);
    const colorName = text(r.colorName, 40);
    const from = text(r.from, 40);
    const to = text(r.to, 40);
    if (!id || !name || !from || !to) {
      return { ok: false, error: `${label} needs an id, name, from and to.` };
    }
    if (seen.has(id.toLowerCase())) return { ok: false, error: `${label} has a duplicate id.` };
    seen.add(id.toLowerCase());

    let frequencyMinutes: number | null = null;
    if (r.frequencyMinutes !== null && r.frequencyMinutes !== undefined && r.frequencyMinutes !== '') {
      const n = Number(r.frequencyMinutes);
      if (!Number.isInteger(n) || n < 1 || n > 240) {
        return { ok: false, error: `${label} frequency must be 1 to 240 minutes, or empty.` };
      }
      frequencyMinutes = n;
    }

    const hm = (v: unknown): string | null => {
      if (v === null || v === undefined || v === '') return '';
      const s = String(v).trim();
      return HM_RE.test(s) ? s : null;
    };
    const firstDeparture = hm(r.firstDeparture);
    if (firstDeparture === null) return { ok: false, error: `${label} first departure must be HH:mm or empty.` };
    const lastDeparture = hm(r.lastDeparture);
    if (lastDeparture === null) return { ok: false, error: `${label} last departure must be HH:mm or empty.` };

    let durationMinutes: number | null = null;
    if (r.durationMinutes !== null && r.durationMinutes !== undefined && r.durationMinutes !== '') {
      const n = Number(r.durationMinutes);
      if (!Number.isInteger(n) || n < 1 || n > 600) {
        return { ok: false, error: `${label} duration must be 1 to 600 minutes, or empty.` };
      }
      durationMinutes = n;
    }

    routes.push({
      id,
      name,
      colorName,
      from,
      to,
      frequencyMinutes,
      firstDeparture,
      lastDeparture,
      durationMinutes,
      active: Boolean(r.active),
      verified: Boolean(r.verified),
    });
  }
  return { ok: true, routes };
}
