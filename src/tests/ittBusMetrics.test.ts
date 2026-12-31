import {
  classifyIttRush,
  computeIttBusMetrics,
  computeIttBusCongestion,
  DEFAULT_ITT_BUS_THRESHOLDS,
} from '../utils/ittBusMetrics';
import type { IttBusTrip } from '../utils/ittBusTrips';

let passed = 0, failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const NOW = '2026-12-30T08:00:00.000Z'; // 12:00 GST, 2026-12-30
const base: IttBusTrip = {
  internalId: 'x', tripId: 'ITT-001', busNumber: '12', fromArea: 'A', toArea: 'C', route: 'Alpha -> Charlie',
  operationalDate: '', inboundFlight: 'EK1', outboundFlight: 'EK2', destination: 'LHR', gate: 'A1',
  passengerCount: 8, linkedConnectionIds: [], dispatchPaxSnapshot: 8,
  releaseTimestamp: '2026-12-30T03:00:00.000Z', arrivalTimestamp: '',
  releasedBy: 'ALI', receivedBy: '', status: 'In Transit', migrationReviewStatus: 'OK',
  createdAt: '2026-12-30T03:00:00.000Z', updatedAt: '2026-12-30T03:00:00.000Z', recordVersion: 1, auditEvents: [],
};
const empty = computeIttBusMetrics([], NOW, DEFAULT_ITT_BUS_THRESHOLDS);
check('empty: active 0', empty.activeBuses === 0);
check('empty: released 0', empty.busesReleasedToday === 0);
check('empty: arrived 0', empty.busesArrivedToday === 0);
check('empty: completed 0', empty.completedTransfersToday === 0);
check('empty: total pax 0', empty.totalPassengersToday === 0);
check('empty: rush null', empty.rushConnections === null);
check('empty: delayed null', empty.delayedTransfers === null);
check('empty: t2 0', empty.t2TransfersToday === 0);
check('empty: pending null', empty.pendingTransfers === null);

const inTransit = { ...base, tripId: 'ITT-001', passengerCount: 8 };
const arrivedToday: IttBusTrip = {
  ...base, tripId: 'ITT-002', passengerCount: 12, status: 'Arrived',
  arrivalTimestamp: '2026-12-30T03:20:00.000Z', handoverStatus: 'Pending', recordVersion: 2,
};
const oldArrived: IttBusTrip = {
  ...base, tripId: 'ITT-003', passengerCount: 30, status: 'Arrived',
  releaseTimestamp: '2026-12-29T03:00:00.000Z', arrivalTimestamp: '2026-12-29T03:20:00.000Z',
  handoverStatus: 'Confirmed', createdAt: '2026-12-29T03:00:00.000Z', recordVersion: 2,
};
const m = computeIttBusMetrics([inTransit, arrivedToday, oldArrived], NOW, DEFAULT_ITT_BUS_THRESHOLDS);
check('active 1', m.activeBuses === 1, String(m.activeBuses));
check('released today 2', m.busesReleasedToday === 2, String(m.busesReleasedToday));
check('arrived today 1', m.busesArrivedToday === 1, String(m.busesArrivedToday));
check('total pax today 20', m.totalPassengersToday === 20, String(m.totalPassengersToday));
check('pending handover not completed', m.completedTransfersToday === 0, String(m.completedTransfersToday));

const confirmed = computeIttBusMetrics([inTransit, { ...arrivedToday, handoverStatus: 'Confirmed' }], NOW, DEFAULT_ITT_BUS_THRESHOLDS);
check('confirmed handover counts as completed', confirmed.completedTransfersToday === 1);

const cancelled: IttBusTrip = { ...inTransit, tripId: 'ITT-004', status: 'Cancelled' };
const mc = computeIttBusMetrics([cancelled], NOW, DEFAULT_ITT_BUS_THRESHOLDS);
check('cancelled excluded from active', mc.activeBuses === 0);
check('cancelled excluded from total pax', mc.totalPassengersToday === 0);
const t2Trip: IttBusTrip = { ...inTransit, tripId: 'ITT-030', fromArea: 'C', toArea: 'T2' };
const mt2 = computeIttBusMetrics([t2Trip], NOW, DEFAULT_ITT_BUS_THRESHOLDS);
check('t2 transfer counted today', mt2.t2TransfersToday === 1, String(mt2.t2TransfersToday));
const t2Cancelled: IttBusTrip = { ...t2Trip, tripId: 'ITT-031', status: 'Cancelled' };
check('cancelled t2 not counted', computeIttBusMetrics([t2Cancelled], NOW, DEFAULT_ITT_BUS_THRESHOLDS).t2TransfersToday === 0);

const NO_LIMITS = { rushWarningMinutes: null, rushCriticalMinutes: null };
const LIMITS = { rushWarningMinutes: 60, rushCriticalMinutes: 30 };
check('rush null minutes with limits -> NoFlight', classifyIttRush(null, LIMITS) === 'NoFlight');
check('rush unset limits -> NotSet', classifyIttRush(10, NO_LIMITS) === 'NotSet');
check('rush 45 -> Rush', classifyIttRush(45, LIMITS) === 'Rush');
check('rush 30 -> Critical', classifyIttRush(30, LIMITS) === 'Critical');
check('rush -5 -> Critical', classifyIttRush(-5, LIMITS) === 'Critical');
check('rush 75 -> Normal', classifyIttRush(75, LIMITS) === 'Normal');
check('rush 61 -> Normal', classifyIttRush(61, LIMITS) === 'Normal');
check('rush limits unset with null minutes -> NotSet', classifyIttRush(null, NO_LIMITS) === 'NotSet');

const withThresholds = { ...DEFAULT_ITT_BUS_THRESHOLDS, rushWarningMinutes: 60, rushCriticalMinutes: 30 };
check('rushCount 7', computeIttBusMetrics([], NOW, withThresholds, 7).rushConnections === 7);
check('rushCount undefined -> null', computeIttBusMetrics([], NOW, withThresholds, undefined).rushConnections === null);
check('rushCount without limits -> null', computeIttBusMetrics([], NOW, DEFAULT_ITT_BUS_THRESHOLDS, 7).rushConnections === null);

// congestion
const fiveMinAgo = { ...inTransit, tripId: 'ITT-010', toArea: 'C' as const, releaseTimestamp: '2026-12-30T07:55:00.000Z' };
const tenMinAgo = { ...inTransit, tripId: 'ITT-011', toArea: 'C' as const, releaseTimestamp: '2026-12-30T07:50:00.000Z' };
const thirtyMinAgo = { ...inTransit, tripId: 'ITT-012', toArea: 'A' as const, releaseTimestamp: '2026-12-30T07:30:00.000Z' };
const c1 = computeIttBusCongestion([fiveMinAgo, tenMinAgo, thirtyMinAgo], NOW, 20);
check('one congested area C', c1.length === 1 && c1[0].area === 'C' && c1[0].warning === true, JSON.stringify(c1.map((c) => c.area)));
check('two buses in area C', c1[0].inTransit.length === 2);
const c2 = computeIttBusCongestion([fiveMinAgo], NOW, 20);
check('single bus no warning', c2.length === 1 && c2[0].warning === false);
const c3 = computeIttBusCongestion([arrivedToday, cancelled, oldArrived], NOW, 20);
check('arrived and cancelled ignored', c3.length === 0);
check('empty congestion', computeIttBusCongestion([], NOW, 20).length === 0);

// Task 4: overdue grace and pre-release trips
check('default grace 0', DEFAULT_ITT_BUS_THRESHOLDS.overdueGraceMinutes === 0);
const pendingToday: IttBusTrip = { ...inTransit, tripId: 'ITT-040', status: 'Pending', busNumber: '', releaseTimestamp: '' };
const assignedToday: IttBusTrip = { ...inTransit, tripId: 'ITT-041', status: 'Assigned', releaseTimestamp: '', firstClass: 1, businessClass: 0, premiumEconomy: 0, economyClass: 0, passengerCount: 1 };
const mp = computeIttBusMetrics([inTransit, pendingToday, assignedToday], NOW, DEFAULT_ITT_BUS_THRESHOLDS);
check('pending/assigned not active', mp.activeBuses === 1, String(mp.activeBuses));
check('pending/assigned not released today', mp.busesReleasedToday === 1, String(mp.busesReleasedToday));
check('pending/assigned not in pax total', mp.totalPassengersToday === 8, String(mp.totalPassengersToday));
const t2Assigned: IttBusTrip = { ...assignedToday, tripId: 'ITT-042', fromArea: 'C', toArea: 'T2' };
check('assigned T2 not counted', computeIttBusMetrics([t2Assigned], NOW, DEFAULT_ITT_BUS_THRESHOLDS).t2TransfersToday === 0);
const withGrace = { ...DEFAULT_ITT_BUS_THRESHOLDS, overdueGraceMinutes: 12 };
check('grace field is part of thresholds', withGrace.overdueGraceMinutes === 12);
check('thresholds stay pure data', computeIttBusMetrics([], NOW, withGrace).activeBuses === 0);

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
