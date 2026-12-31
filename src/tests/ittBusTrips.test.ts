import assert from 'node:assert';
import { formatTripId, parseTripCounter, tripHaystack, filterTrips, journeyDurationMinutes, formatDuration, gstDateFromIso, gstHmFromIso, tripCabinBreakdown, cabinTotal, cabinLabel, routeLabel, normalizeRouteArea, isSupervisorRole, paxShortLabel } from '../utils/ittBusTrips';
import { isFlydubaiFlight, ittConnectingMinutes } from '../utils/ittBusFlightLookup';
import type { IttBusTrip } from '../utils/ittBusTrips';

let passed = 0, failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

// formatTripId
check('ITT-001', formatTripId(1) === 'ITT-001');
check('ITT-999', formatTripId(999) === 'ITT-999');
check('ITT-1000', formatTripId(1000) === 'ITT-1000');
check('ITT-1001', formatTripId(1001) === 'ITT-1001');

// parseTripCounter
check('parse 001', parseTripCounter('ITT-001') === 1);
check('parse 1000', parseTripCounter('ITT-1000') === 1000);
check('parse invalid', parseTripCounter('foo') === 0);

// journey duration across midnight
const mins = journeyDurationMinutes('2026-12-17T23:50:00.000Z', '2026-12-18T00:10:00.000Z');
check('midnight duration 20', mins === 20);
check('formatDuration', formatDuration(20) === '20m');
check('formatDuration 60', formatDuration(60) === '1h');

// search
const t: IttBusTrip = {
  internalId: 'x', tripId: 'ITT-007', busNumber: '12', fromArea: 'A', toArea: 'C', route: 'Alpha -> Charlie',
  operationalDate: '2026-12-17', inboundFlight: 'EK123', outboundFlight: 'EK456', destination: 'LHR', gate: 'A12',
  passengerCount: 42, linkedConnectionIds: ['conn-1'], dispatchPaxSnapshot: 42, releaseTimestamp: '2026-12-17T10:00:00Z',
  arrivalTimestamp: '', releasedBy: 'Alice', receivedBy: '', status: 'In Transit', migrationReviewStatus: 'OK',
  createdAt: '2026-12-17T10:00:00Z', updatedAt: '2026-12-17T10:00:00Z', recordVersion: 1, auditEvents: [],
};
const h = tripHaystack(t);
check('haystack includes tripId', h.includes('itt-007'));
check('haystack includes bus', h.includes('12'));
check('haystack includes flight', h.includes('ek123'));
check('haystack includes conn', h.includes('conn-1'));
check('haystack includes pax', h.includes('42'));

const res = filterTrips([t], 'all', 'ek123');
check('search returns 1', res.length === 1);
const res2 = filterTrips([t], 'all', 'NONEXISTENT');
check('search returns 0', res2.length === 0);
const caseRes = filterTrips([t], 'all', 'EK123'.toLowerCase());
check('case-insensitive', caseRes.length === 1);

// filter in transit
const arrived = { ...t, tripId: 'ITT-008', status: 'Arrived' as const, arrivalTimestamp: '2026-12-17T11:00:00Z' };
const inTransitOnly = filterTrips([t, arrived], 'intransit', '');
check('intransit filter', inTransitOnly.length === 1 && inTransitOnly[0].tripId === 'ITT-007');

// newest first
const older = { ...t, tripId: 'ITT-006', releaseTimestamp: '2026-12-16T10:00:00Z' };
const sorted = filterTrips([older, t], 'all', '');
check('newest first', sorted[0].tripId === 'ITT-007');

// reset search behavior (filter with empty query returns all)
const all = filterTrips([t, arrived], 'all', '');
check('empty query returns all', all.length === 2);

// cabin breakdown helpers
check('old trip has no cabin breakdown', tripCabinBreakdown({}) === null);
check('old trip cabin label is dash', cabinLabel(null) === '—');
const c12 = tripCabinBreakdown({ firstClass: 2, businessClass: 4, premiumEconomy: 0, economyClass: 6 });
check('cabin total 12', Boolean(c12) && cabinTotal(c12!) === 12);
check('cabin label order F J W Y', cabinLabel(c12) === 'F 2 · J 4 · W 0 · Y 6');
const partial = tripCabinBreakdown({ economyClass: 5 });
check('partial cabin data fills zeros', Boolean(partial) && partial!.firstClass === 0 && partial!.economyClass === 5 && cabinTotal(partial!) === 5);
check('zero cabin still prints W 0', cabinLabel(c12)!.includes('W 0'));
check('haystack includes cabin label', tripHaystack({ ...t, firstClass: 2, businessClass: 4, premiumEconomy: 0, economyClass: 6 }).includes('f 2'));
check('old trip haystack has no cabin label', !tripHaystack(t).includes('f 0'));

// Terminal 2 route area
check('routeLabel T2', routeLabel('T2') === 'Terminal 2');
check('routeLabel Charlie unchanged', routeLabel('C') === 'Charlie');
check('normalizeRouteArea T2', normalizeRouteArea('T2') === 'T2');
const t2Trip: IttBusTrip = { ...t, tripId: 'ITT-020', toArea: 'T2' };
check('t2 filter keeps T2 trip', filterTrips([t, t2Trip], 't2', '').length === 1 && filterTrips([t, t2Trip], 't2', '')[0].tripId === 'ITT-020');
check('t2 filter drops A-C trip', filterTrips([t], 't2', '').length === 0);
check('t2 haystack search', filterTrips([t2Trip], 'all', 'terminal 2').length === 1);
check('FZ 102 is flydubai', isFlydubaiFlight('FZ 102') === true);
check('fz102 is flydubai', isFlydubaiFlight('fz102') === true);
check('EK 583 is not flydubai', isFlydubaiFlight('EK 583') === false);
check('FZ without number is not flydubai', isFlydubaiFlight('FZ') === false);

// direction filters
const cToA: IttBusTrip = { ...t, tripId: 'ITT-021', fromArea: 'C', toArea: 'A', route: 'Charlie -> Alpha' };
const aToT2: IttBusTrip = { ...t, tripId: 'ITT-022', fromArea: 'A', toArea: 'T2', route: 'Alpha -> T2' };
const dirSet = [t, cToA, aToT2];
const ac = filterTrips(dirSet, 'alpha-to-charlie', '');
check('alpha-to-charlie returns only A->C', ac.length === 1 && ac[0].tripId === 'ITT-007', ac.map((x) => x.tripId).join(','));
const ca = filterTrips(dirSet, 'charlie-to-alpha', '');
check('charlie-to-alpha returns only C->A', ca.length === 1 && ca[0].tripId === 'ITT-021', ca.map((x) => x.tripId).join(','));

// supervisor role rule (mirror of server)
check('isSupervisorRole Operations Controller false', isSupervisorRole('Operations Controller') === false);
check('isSupervisorRole Supervisor true', isSupervisorRole('Supervisor') === true);
check('isSupervisorRole Manager true', isSupervisorRole('Manager') === true);
check('isSupervisorRole Agent false', isSupervisorRole('Agent') === false);
check('isSupervisorRole empty false', isSupervisorRole('') === false);

// T-Desk board: Pending/Assigned trip fields and short pax label
check('paxShortLabel skips zero cabins', paxShortLabel({ firstClass: 0, businessClass: 2, premiumEconomy: 0, economyClass: 4 }) === 'J2 Y4');
check('paxShortLabel full order', paxShortLabel({ firstClass: 1, businessClass: 2, premiumEconomy: 3, economyClass: 10 }) === 'F1 J2 W3 Y10');
check('paxShortLabel all zero is dash', paxShortLabel({ firstClass: 0, businessClass: 0, premiumEconomy: 0, economyClass: 0 }) === '—');
check('paxShortLabel null is dash', paxShortLabel(null) === '—');
const pendingTrip: IttBusTrip = { ...t, status: 'Pending', source: 'manual', dueAt: '2026-12-31T11:05:00.000Z', inboundGate: 'A9' };
const assignedTrip: IttBusTrip = { ...t, tripId: 'ITT-030', status: 'Assigned', source: 'action-plan', sourceKey: 'EK1|EK2|2026-12-31' };
check('Pending trip is a valid IttBusTrip', pendingTrip.status === 'Pending' && pendingTrip.inboundGate === 'A9');
check('Assigned trip is a valid IttBusTrip', assignedTrip.status === 'Assigned' && assignedTrip.sourceKey === 'EK1|EK2|2026-12-31');
check('haystack includes inbound gate', tripHaystack(pendingTrip).includes('a9'));
check('haystack includes source key', tripHaystack(assignedTrip).includes('ek1|ek2|2026-12-31'));

// Connecting time: inbound arrival to outbound departure
const inb: any = { flightNumber: 'EK863', arrivalDepartureFlag: 'A', scheduledOnblockTime: '2026-12-31T12:15:00+04:00', estimatedOnBlockTime: '2026-12-31T12:18:00+04:00', actualOnBlockTime: '', actualLandingTime: '' };
const outb: any = { flightNumber: 'EK181', arrivalDepartureFlag: 'D', scheduledoffblockTime: '2026-12-31T14:05:00+04:00', estimatedOffBlockTime: '2026-12-31T14:05:00+04:00' };
check('connecting time ETA to ETD', ittConnectingMinutes(inb, outb) === 107);
check('connecting time uses actual arrival', ittConnectingMinutes({ ...inb, actualLandingTime: '2026-12-31T12:30:00+04:00' }, outb) === 95);
check('connecting time falls back to scheduled', ittConnectingMinutes({ ...inb, estimatedOnBlockTime: '' }, { ...outb, estimatedOffBlockTime: '' }) === 110);
check('connecting time null without both flights', ittConnectingMinutes(inb, null) === null && ittConnectingMinutes(null, outb) === null);
check('connecting time null without times', ittConnectingMinutes({ flightNumber: 'EK863' } as any, outb) === null);
check('connecting time can be negative', (ittConnectingMinutes({ ...inb, estimatedOnBlockTime: '2026-12-31T14:30:00+04:00' }, outb) ?? 0) < 0);

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);