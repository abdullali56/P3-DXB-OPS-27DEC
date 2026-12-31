import {
  actionPlanSourceKey,
  buildActionPlanCards,
  ITT_BOARD_COLUMNS,
  transferStage,
  overdueMinutes,
  resolveTripDueAt,
  closedOnGstDate,
  currentShiftStartMs,
  compactFlights,
  buildTripCards,
  sortCards,
  mergeBoardColumns,
  filterBoardCards,
  type IttTransferCard,
} from '../utils/ittTransferBoard';
import type { IttBusTrip } from '../utils/ittBusTrips';

let passed = 0, failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const NOW = Date.parse('2026-12-31T11:05:00.000Z'); // 15:05 GST
const TODAY = '2026-12-31';

const baseTrip: IttBusTrip = {
  internalId: 'x', tripId: 'ITT-001', busNumber: '118', fromArea: 'A', toArea: 'C', route: 'A -> C',
  operationalDate: TODAY, inboundFlight: 'EK 802', outboundFlight: 'AT 247', destination: 'cmn',
  gate: 'C60/D17', inboundGate: 'A9', passengerCount: 1, linkedConnectionIds: [], dispatchPaxSnapshot: 1,
  economyClass: 1, firstClass: 0, businessClass: 0, premiumEconomy: 0,
  dueAt: '2026-12-31T10:55:00.000Z', releaseTimestamp: '2026-12-31T10:40:00.000Z', arrivalTimestamp: '',
  releasedBy: 'ALI', receivedBy: '', status: 'Assigned', migrationReviewStatus: 'OK',
  createdAt: '2026-12-31T10:00:00.000Z', updatedAt: '2026-12-31T10:00:00.000Z', recordVersion: 2, auditEvents: [],
};

// columns
check('columns order', ITT_BOARD_COLUMNS.map((c) => c.id).join(',') === 'pending,assigned,intransit,overdue,closed');
check('column labels', ITT_BOARD_COLUMNS.map((c) => c.label).join(',') === 'Pending Bus,Bus Assigned,In Transit,Overdue,Closed Today');
check('overdue column is not closed today', !ITT_BOARD_COLUMNS.some((c) => /closed/i.test(c.label) && c.id !== 'closed'));

// stage rules
check('pending is never overdue', transferStage('Pending', '2026-12-31T09:00:00.000Z', NOW, 0) === 'pending');
check('assigned overdue', transferStage('Assigned', '2026-12-31T10:55:00.000Z', NOW, 0) === 'overdue');
check('assigned with grace', transferStage('Assigned', '2026-12-31T10:55:00.000Z', NOW, 10) === 'assigned');
check('in transit overdue', transferStage('In Transit', '2026-12-31T10:55:00.000Z', NOW, 0) === 'overdue');
check('in transit on time', transferStage('In Transit', '2026-12-31T11:10:00.000Z', NOW, 0) === 'intransit');
check('no due date stays in transit', transferStage('In Transit', '', NOW, 0) === 'intransit');
check('arrived is closed', transferStage('Arrived', '', NOW, 0) === 'closed');
check('cancelled is closed', transferStage('Cancelled', '', NOW, 0) === 'closed');
check('overdue minutes 10', overdueMinutes('2026-12-31T10:55:00.000Z', NOW, 0) === 10);
check('overdue minutes null on time', overdueMinutes('2026-12-31T11:10:00.000Z', NOW, 0) === null);

// midnight case (Review Focus 3)
const dueLate = '2026-12-31T19:50:00.000Z'; // 23:50 GST 2026-12-31
const justAfterMidnight = Date.parse('2026-12-31T20:05:00.000Z'); // 00:05 GST 2027-01-01
check('midnight overdue 15', overdueMinutes(dueLate, justAfterMidnight, 0) === 15 && transferStage('In Transit', dueLate, justAfterMidnight, 0) === 'overdue');

// closed today in GST
const arrivedToday = { ...baseTrip, tripId: 'ITT-005', destination: 'LHR', outboundFlight: 'EK 505', status: 'Arrived' as const, arrivalTimestamp: '2026-12-31T10:50:00.000Z' };
const arrivedOld = { ...baseTrip, tripId: 'ITT-006', destination: 'xx1', status: 'Arrived' as const, arrivalTimestamp: '2026-12-30T10:50:00.000Z' };
check('arrived today closed today', closedOnGstDate(arrivedToday, TODAY) === true);
check('old arrived not closed today', closedOnGstDate(arrivedOld, TODAY) === false);
const cancelledToday = { ...baseTrip, tripId: 'ITT-007', destination: 'NBO', outboundFlight: 'EK 707', status: 'Cancelled' as const, releaseTimestamp: '', updatedAt: '2026-12-31T09:00:00.000Z', exceptions: [{ code: 'CANCELLED' as const, note: '', operator: 'SUP', at: '2026-12-31T09:00:00.000Z' }] };
const cancelledOld = { ...cancelledToday, tripId: 'ITT-008', updatedAt: '2026-12-30T09:00:00.000Z', exceptions: [{ code: 'CANCELLED' as const, note: '', operator: 'SUP', at: '2026-12-30T09:00:00.000Z' }] };
check('cancelled today closed today', closedOnGstDate(cancelledToday, TODAY) === true);
check('cancelled yesterday not closed today', closedOnGstDate(cancelledOld, TODAY) === false);
const pendingManual = { ...baseTrip, tripId: 'ITT-009', destination: 'DXB', outboundFlight: 'EK 909', status: 'Pending' as const, busNumber: '', releaseTimestamp: '' };
const assignedNoGate = { ...baseTrip, tripId: 'ITT-012', destination: 'JFK', outboundFlight: 'EK 912', status: 'Assigned' as const, inboundGate: undefined, dueAt: '2026-12-31T11:10:00.000Z' };
const inTransitNow = { ...baseTrip, tripId: 'ITT-013', destination: 'SIN', outboundFlight: 'EK 913', status: 'In Transit' as const, dueAt: '2026-12-31T11:10:00.000Z' };
const assignedOnTime = { ...baseTrip, tripId: 'ITT-015', destination: 'DOH', outboundFlight: 'EK 915', status: 'Assigned' as const, dueAt: '2026-12-31T11:10:00.000Z' };

// compact flights
check('compactFlights removes spaces', compactFlights('EK 802', 'AT 0247') === 'EK802+AT0247');
check('compactFlights outbound only', compactFlights('', 'EK 802') === 'EK802');

const allTrips = [baseTrip, arrivedToday, arrivedOld, pendingManual, cancelledToday, cancelledOld, assignedNoGate, inTransitNow, assignedOnTime];
const cards = buildTripCards(allTrips, [], NOW, 0, TODAY);
const byId = (id: string) => cards.find((c) => c.tripId === id)!;

const assignedCard = byId('ITT-001');
check('card key prefix', assignedCard.key === 'trip:ITT-001');
check('card city upper', assignedCard.city === 'CMN');
check('card flights', compactFlights(assignedCard.inboundFlight, assignedCard.outboundFlight) === 'EK802+AT247');
check('card gates', assignedCard.inboundGate === 'A9' && assignedCard.gate === 'C60/D17');
check('card due label', assignedCard.dueLabel === '14:55', assignedCard.dueLabel);
check('card pax short', assignedCard.paxShort === 'Y1');
check('overdue status line', assignedCard.stage === 'overdue' && assignedCard.statusLine === '+10m overdue' && assignedCard.overdueMinutes === 10, assignedCard.statusLine);
check('old closed trips excluded from board', !cards.some((c) => c.tripId === 'ITT-006' || c.tripId === 'ITT-008'));
check('arrived today kept in closed column', byId('ITT-005').stage === 'closed' && byId('ITT-005').statusLine === 'Arrived 14:50 GST');
check('cancelled today kept in closed column', byId('ITT-007').stage === 'closed' && byId('ITT-007').statusLine === 'Cancelled');
check('pending manual card', byId('ITT-009').stage === 'pending' && byId('ITT-009').statusLine === 'Awaiting bus');
check('assigned without inbound gate', byId('ITT-012').statusLine === 'Bus assigned', byId('ITT-012').statusLine);
check('in transit status line', byId('ITT-013').stage === 'intransit' && byId('ITT-013').statusLine === 'Released 14:40 GST', byId('ITT-013').statusLine);
const noDueCard = buildTripCards([{ ...baseTrip, tripId: 'ITT-014', dueAt: undefined }], [], NOW, 0, TODAY)[0];
check('missing due shows dash', noDueCard.dueLabel === '—' && noDueCard.dueAt === '');

// legacy due fallback from live flight
const legacy = { ...baseTrip, status: 'In Transit' as const, dueAt: undefined };
const liveFlight = { flightNumber: 'AT247', arrivalDepartureFlag: 'D', scheduledoffblockTime: '2026-12-31T11:10:00.000Z' } as any;
check('legacy due from live flight', resolveTripDueAt(legacy, [liveFlight]) === '2026-12-31T11:10:00.000Z', resolveTripDueAt(legacy, [liveFlight]));
check('legacy no flight no due', resolveTripDueAt(legacy, []) === '');

// sorting, merge, filter
const late = { ...baseTrip, tripId: 'ITT-010', dueAt: '2026-12-31T11:30:00.000Z' };
const noDue = { ...baseTrip, tripId: 'ITT-011', dueAt: undefined };
check('sort by due, no due last', sortCards(buildTripCards([noDue, late, baseTrip], [], NOW, 0, TODAY)).map((c) => c.tripId).join(',') === 'ITT-001,ITT-010,ITT-011');
const apCard: IttTransferCard = {
  key: 'ap:EK1|EK2|2026-12-31', tripId: '', source: 'action-plan', sourceKey: 'EK1|EK2|2026-12-31',
  city: 'LHR', inboundFlight: 'EK 802', outboundFlight: 'AT 247', inboundGate: 'A9', gate: 'C60/D17',
  fromArea: 'A', toArea: 'C', dueAt: '', dueLabel: '—', paxShort: 'Y3', busNumber: '',
  stage: 'pending', statusLine: 'Awaiting bus', overdueMinutes: null, cabins: null, releaseTimestamp: '',
};
const merged = mergeBoardColumns([apCard], buildTripCards(allTrips, [], NOW, 0, TODAY));
check('merge puts cards in their columns', merged.pending.length === 2 && merged.assigned.length === 2 && merged.intransit.length === 1, `${merged.pending.length}/${merged.assigned.length}/${merged.intransit.length}/${merged.overdue.length}`);
check('merge puts only overdue cards in the overdue column', merged.overdue.length === 1 && merged.overdue.every((c) => c.stage === 'overdue'), JSON.stringify(merged.overdue.map((c) => [c.tripId, c.stage])));
check('merge puts closed today cards in the closed column', merged.closed.length === 2 && merged.closed.every((c) => c.stage === 'closed') && merged.closed.some((c) => c.tripId === 'ITT-005') && merged.closed.some((c) => c.tripId === 'ITT-007'), JSON.stringify(merged.closed.map((c) => c.tripId)));
check('closed cards are not counted as overdue', merged.overdue.every((c) => c.stage !== 'closed'));
check('merge keeps action plan card', merged.pending.some((c) => c.key === apCard.key));
const filterSet = [assignedCard, byId('ITT-005'), byId('ITT-013')];
check('filter by city', filterBoardCards(filterSet, 'cmn').length === 1);
check('filter by compact flight', filterBoardCards([assignedCard], 'ek802').length === 1);
check('filter by spaced flight', filterBoardCards([assignedCard], 'EK 802').length === 1);
check('filter by bus number', filterBoardCards(filterSet, '118').some((c) => c.tripId === 'ITT-001'));
check('empty query keeps all', filterBoardCards(filterSet, '   ').length === filterSet.length);
check('no match empty', filterBoardCards(filterSet, 'zzz').length === 0);

// Task 3: Pending cards from Action Plan connections
const plan = (over: Record<string, unknown> = {}) => ({
  id: 'p1', date: '2026-12-31', inboundFlight: 'EK 802', outboundFlight: 'EK 817',
  inboundGate: 'A9', inboundBayGate: 'A09/A9', outboundGate: 'C18', outboundBayGate: 'C18/C18',
  destination: 'LHR', classF: 0, classJ: 0, classW: 0, classY: 3, paxCount: 3,
  std: '15:05/31', etdCtd: '15:05/31', outboundEtd: '15:05', connTime: '01:05',
  isIttEligible: true, status: 'VALID', ...over,
} as any);
check('sourceKey compact', actionPlanSourceKey('ek 802', 'EK817', '2026-12-31') === 'EK802|EK817|2026-12-31');
const planCards = buildActionPlanCards([plan()] as any, [], [], NOW, 0);
check('one pending card from plan', planCards.length === 1 && planCards[0].stage === 'pending' && planCards[0].source === 'action-plan', JSON.stringify(planCards));
if (planCards.length === 1) {
  const pc = planCards[0];
  check('plan card key', pc.key === 'ap:EK0802|EK0817|2026-12-31', pc.key);
  check('plan card city', pc.city === 'LHR', pc.city);
  check('plan card route A to C', pc.fromArea === 'A' && pc.toArea === 'C', `${pc.fromArea}/${pc.toArea}`);
  check('plan card gates', pc.inboundGate === 'A9' && pc.gate === 'C18', `${pc.inboundGate}/${pc.gate}`);
  check('plan card pax short', pc.paxShort === 'Y3', pc.paxShort);
  check('plan card status line', pc.statusLine === 'Awaiting bus' && pc.busNumber === '');
  check('plan card dueAt GST', pc.dueAt === '2026-12-31T11:05:00.000Z', pc.dueAt);
}
check('duplicate plan records give one card', buildActionPlanCards([plan(), plan({ id: 'p2' })] as any, [], [], NOW, 0).length === 1);
const savedPending = { ...baseTrip, tripId: 'ITT-050', source: 'action-plan' as const, sourceKey: 'EK0802|EK0817|2026-12-31' };
check('saved trip hides mirror', buildActionPlanCards([plan()] as any, [], [savedPending], NOW, 0).length === 0);
check('cancelled saved trip still hides mirror', buildActionPlanCards([plan()] as any, [], [{ ...savedPending, status: 'Cancelled' as const }], NOW, 0).length === 0);
check('not ITT eligible excluded', buildActionPlanCards([plan({ isIttEligible: false })] as any, [], [], NOW, 0).length === 0);
check('completed plan excluded', buildActionPlanCards([plan({ lifecycleStatus: 'COMPLETED' })] as any, [], [], NOW, 0).length === 0);
{
  const cToA = buildActionPlanCards([plan({ inboundGate: 'C17', inboundBayGate: 'C17/C17', outboundGate: 'A9', outboundBayGate: 'A9/A9' })] as any, [], [], NOW, 0);
  check('Charlie to Alpha included', cToA.length === 1 && cToA[0].fromArea === 'C' && cToA[0].toArea === 'A', JSON.stringify(cToA.map((c) => `${c.fromArea}/${c.toArea}/${c.inboundGate}/${c.gate}`)));
}
check('B gate excluded from auto-fill', buildActionPlanCards([plan({ outboundGate: 'B14', outboundBayGate: 'B14/B14' })] as any, [], [], NOW, 0).length === 0);
check('missing departure time means no dueAt', buildActionPlanCards([plan({ std: '', etdCtd: '', outboundEtd: '' })] as any, [], [], NOW, 0)[0]?.dueAt === '');

// currentShiftStartMs boundaries (05:00 and 17:00 GST)
const at0459 = Date.parse('2026-12-31T00:59:00.000Z'); // 04:59 GST Dec 31
const at0500 = Date.parse('2026-12-31T01:00:00.000Z'); // 05:00 GST Dec 31
const at1659 = Date.parse('2026-12-31T12:59:00.000Z'); // 16:59 GST Dec 31
const at1700 = Date.parse('2026-12-31T13:00:00.000Z'); // 17:00 GST Dec 31
const prevDay17 = Date.parse('2026-12-30T13:00:00.000Z'); // 17:00 GST Dec 30
check('shift boundary before 05:00 uses previous day 17:00', currentShiftStartMs(at0459) === prevDay17);
check('shift boundary at 05:00 uses 05:00', currentShiftStartMs(at0500) === at0500);
check('shift boundary before 17:00 uses 05:00 same day', currentShiftStartMs(at1659) === at0500);
check('shift boundary at 17:00 uses 17:00', currentShiftStartMs(at1700) === at1700);

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
