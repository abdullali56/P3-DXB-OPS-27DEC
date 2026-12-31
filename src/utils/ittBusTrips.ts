/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus trip helpers: types, route labels, GST date/time helpers,
 * universal search haystack, filters, sorting, duration helpers.
 *
 * Bus number is NOT a primary key. Every release creates a new immutable Trip.
 */
export type IttTripStatus = 'Pending' | 'Assigned' | 'In Transit' | 'Arrived' | 'Cancelled';

export type IttTripExceptionCode =
  | 'BUS_DELAYED'
  | 'BUS_CHANGED'
  | 'PAX_NOT_LOCATED'
  | 'PARTIAL_TRANSFER'
  | 'MISSED_CONNECTION'
  | 'CANCELLED';

export interface IttTripException {
  code: IttTripExceptionCode;
  note: string;
  operator: string;
  at: string;
}

export type IttBusRouteArea = 'A' | 'C' | 'T2';

export interface IttBusTripAuditEvent {
  id: string;
  action:
    | 'RELEASED'
    | 'ARRIVED'
    | 'ESCORT_UPDATED'
    | 'ESCORT_CLEARED'
    | 'HANDOVER_CONFIRMED'
    | 'EXCEPTION_ADDED'
    | 'CANCELLED'
    | 'ASSIGNED';
  operator: string;
  at: string;
  fromVersion: number;
  toVersion: number;
}

export interface IttBusTrip {
  internalId: string;
  tripId: string; // display ITT-###
  busNumber: string;
  fromArea: IttBusRouteArea;
  toArea: IttBusRouteArea;
  route: string; // "Alpha -> Charlie"
  operationalDate: string; // GST YYYY-MM-DD
  inboundFlight: string;
  outboundFlight: string;
  destination: string;
  gate: string;
  passengerCount: number;
  /** Cabin breakdown entered at dispatch. Missing on trips saved before this field existed. */
  firstClass?: number;
  businessClass?: number;
  premiumEconomy?: number;
  economyClass?: number;
  /** True when the Terminal 2 transfer checks were confirmed at release. */
  t2Verified?: boolean;
  /** Where the transfer came from. Missing = old trip. */
  source?: 'action-plan' | 'manual';
  /** Action Plan connection identity (inbound|outbound|date). Missing on manual and old trips. */
  sourceKey?: string;
  /** UTC ISO time when the bus is due (the outbound departure date and time). */
  dueAt?: string;
  /** Arrival-side gate, for example A9. The existing gate field holds the departure gate(s). */
  inboundGate?: string;
  linkedConnectionIds: string[];
  dispatchPaxSnapshot: number;
  releaseTimestamp: string; // UTC ISO
  arrivalTimestamp: string; // UTC ISO
  releasedBy: string;
  receivedBy: string;
  /** Staff member who escorted the passengers (typed by the operator on arrival). */
  escortedBy?: string;
  /** Operator note saved with the arrival, for example "PAX RUSH TO GATE BY KHAN". */
  arrivalNote?: string;
  /** Set to Pending when an arrived trip is read without this field. */
  handoverStatus?: 'Pending' | 'Confirmed';
  handedOverBy?: string;
  handedOverAt?: string;
  exceptions?: IttTripException[];
  status: IttTripStatus;
  migrationReviewStatus: 'OK' | 'REVIEW';
  createdAt: string; // UTC ISO
  updatedAt: string; // UTC ISO
  recordVersion: number;
  idempotencyKey?: string;
  idempotencyFingerprint?: string;
  auditEvents: IttBusTripAuditEvent[];
}

export const ITT_TRIP_ID_PREFIX = 'ITT-';

export function formatTripId(counter: number): string {
  const n = Math.max(1, Math.floor(counter));
  return `${ITT_TRIP_ID_PREFIX}${String(n).padStart(3, '0')}`;
}

export function parseTripCounter(tripId: string): number {
  const m = String(tripId || '').match(/^ITT-(\d+)$/i);
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : 0;
}

export function routeLabel(area: IttBusRouteArea | string): string {
  const v = String(area || '').trim().toUpperCase();
  if (v === 'A' || v === 'ALPHA') return 'Alpha';
  if (v === 'C' || v === 'CHARLIE') return 'Charlie';
  if (v === 'T2') return 'Terminal 2';
  return v || '';
}

export function routeString(from: IttBusRouteArea | string, to: IttBusRouteArea | string): string {
  return `${routeLabel(from)} -> ${routeLabel(to)}`;
}

export function normalizeRouteArea(value: unknown): IttBusRouteArea | '' {
  const v = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (v === 'A' || v === 'ALPHA') return 'A';
  if (v === 'C' || v === 'CHARLIE' || v === 'ECHO') return 'C';
  if (v === 'T2') return 'T2';
  return '';
}

export function gstHmFromIso(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    return `${get('hour')}:${get('minute')}`;
  } catch {
    return '';
  }
}

export function gstDateFromIso(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return '';
  }
}

export function journeyDurationMinutes(releaseIso: string, arrivalIso: string): number | null {
  if (!releaseIso || !arrivalIso) return null;
  const a = Date.parse(releaseIso);
  const b = Date.parse(arrivalIso);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b - a) / 60000);
}

export function formatDuration(mins: number | null): string {
  if (mins === null || !Number.isFinite(mins)) return '-';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export interface IttTripCabins {
  firstClass: number;
  businessClass: number;
  premiumEconomy: number;
  economyClass: number;
}

const CABIN_KEYS: (keyof IttTripCabins)[] = ['firstClass', 'businessClass', 'premiumEconomy', 'economyClass'];

/** Cabin counts for a trip. Returns null when the trip has no cabin fields (old trips). */
export function tripCabinBreakdown(t: Partial<IttTripCabins> | null | undefined): IttTripCabins | null {
  if (!t) return null;
  const present = CABIN_KEYS.some((k) => typeof t[k] === 'number' && Number.isFinite(t[k] as number));
  if (!present) return null;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
  return {
    firstClass: n(t.firstClass),
    businessClass: n(t.businessClass),
    premiumEconomy: n(t.premiumEconomy),
    economyClass: n(t.economyClass),
  };
}

export function cabinTotal(c: IttTripCabins): number {
  return c.firstClass + c.businessClass + c.premiumEconomy + c.economyClass;
}

export function cabinLabel(c: IttTripCabins | null): string {
  if (!c) return '—';
  return `F ${c.firstClass} · J ${c.businessClass} · W ${c.premiumEconomy} · Y ${c.economyClass}`;
}

/** Short cabin text for a board card: only non-zero cabins, in F J W Y order. */
export function paxShortLabel(c: IttTripCabins | null): string {
  if (!c) return '—';
  const parts: string[] = [];
  if (c.firstClass > 0) parts.push(`F${c.firstClass}`);
  if (c.businessClass > 0) parts.push(`J${c.businessClass}`);
  if (c.premiumEconomy > 0) parts.push(`W${c.premiumEconomy}`);
  if (c.economyClass > 0) parts.push(`Y${c.economyClass}`);
  return parts.length > 0 ? parts.join(' ') : '—';
}

export function tripHaystack(t: IttBusTrip): string {
  const parts = [
    t.tripId, t.internalId, t.busNumber, t.inboundFlight, t.outboundFlight, t.destination,
    t.gate, t.inboundGate, t.sourceKey, t.dueAt, t.fromArea, t.toArea, t.route, routeLabel(t.fromArea), routeLabel(t.toArea), t.status, t.operationalDate,
    t.releasedBy, t.receivedBy, t.escortedBy, t.arrivalNote, t.releaseTimestamp, t.arrivalTimestamp,
    t.handoverStatus, t.handedOverBy, ...(t.exceptions || []).flatMap((e) => [e.code, e.note]),
    t.migrationReviewStatus, String(t.passengerCount), String(t.dispatchPaxSnapshot),
    ...(tripCabinBreakdown(t) ? [cabinLabel(tripCabinBreakdown(t))] : []),
    ...(t.linkedConnectionIds || []),
  ];
  return parts.map((p) => String(p || '').toLowerCase()).join(' ');
}

export type IttTripFilter =
  | 'all'
  | 'intransit'
  | 'arrived'
  | 'alpha'
  | 'charlie'
  | 't2'
  | 'alpha-to-charlie'
  | 'charlie-to-alpha'
  | 'date'
  | 'route';

export function filterTrips(trips: IttBusTrip[], filter: IttTripFilter, query: string, dateFilter?: string, routeFilter?: string): IttBusTrip[] {
  let list = Array.isArray(trips) ? [...trips] : [];
  const q = String(query || '').trim().toLowerCase();
  if (q) {
    list = list.filter((t) => tripHaystack(t).includes(q));
  }
  switch (filter) {
    case 'intransit':
      list = list.filter((t) => t.status === 'In Transit');
      break;
    case 'arrived':
      list = list.filter((t) => t.status === 'Arrived');
      break;
    case 'alpha':
      list = list.filter((t) => t.fromArea === 'A' || t.toArea === 'A');
      break;
    case 'charlie':
      list = list.filter((t) => t.fromArea === 'C' || t.toArea === 'C');
      break;
    case 't2':
      list = list.filter((t) => t.fromArea === 'T2' || t.toArea === 'T2');
      break;
    case 'alpha-to-charlie':
      list = list.filter((t) => t.fromArea === 'A' && t.toArea === 'C');
      break;
    case 'charlie-to-alpha':
      list = list.filter((t) => t.fromArea === 'C' && t.toArea === 'A');
      break;
    case 'date':
      if (dateFilter) list = list.filter((t) => t.operationalDate === dateFilter || gstDateFromIso(t.releaseTimestamp) === dateFilter);
      break;
    case 'route':
      if (routeFilter) list = list.filter((t) => t.route === routeFilter || `${t.fromArea}->${t.toArea}` === routeFilter);
      break;
    default:
      break;
  }
  // newest release first
  list.sort((a, b) => {
    const ta = Date.parse(a.releaseTimestamp || a.createdAt || '') || 0;
    const tb = Date.parse(b.releaseTimestamp || b.createdAt || '') || 0;
    if (tb !== ta) return tb - ta;
    return (b.recordVersion || 0) - (a.recordVersion || 0);
  });
  return list;
}

/**
 * Client mirror of the server supervisor rule. Used for wording only, never for
 * access. A supervisor has a role that contains "supervisor" or "manager".
 */
export function isSupervisorRole(role?: string): boolean {
  const r = String(role || '').toLowerCase();
  return r.includes('supervisor') || r.includes('manager');
}

export function activeTripsForBus(trips: IttBusTrip[], busNumber: string): IttBusTrip[] {
  const bn = String(busNumber || '').trim().toLowerCase();
  if (!bn) return [];
  return (trips || []).filter((t) => String(t.busNumber || '').trim().toLowerCase() === bn && t.status === 'In Transit');
}

export function hasActiveTrip(trips: IttBusTrip[], busNumber: string): boolean {
  return activeTripsForBus(trips, busNumber).length > 0;
}