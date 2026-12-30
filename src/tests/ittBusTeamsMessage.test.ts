import { buildIttBusTeamsUpdate } from '../utils/ittBusTeamsMessage';
import type { IttBusTrip } from '../utils/ittBusTrips';

let passed = 0, failed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.error('  FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

const base: IttBusTrip = {
  internalId: 'trip-1', tripId: 'ITT-004', busNumber: '543', fromArea: 'A', toArea: 'C', route: 'Alpha -> Charlie',
  operationalDate: '', inboundFlight: 'EK 523', outboundFlight: 'EK 583', destination: 'London Heathrow', gate: 'A22',
  passengerCount: 10, firstClass: 0, businessClass: 0, premiumEconomy: 0, economyClass: 10,
  linkedConnectionIds: [], dispatchPaxSnapshot: 10,
  releaseTimestamp: '2026-12-30T03:17:33.804Z', arrivalTimestamp: '2026-12-30T03:32:19.317Z',
  releasedBy: 'ALI', receivedBy: 'ALI', escortedBy: 'KHAN', arrivalNote: 'PAX RUSH TO GATE BY KHAN',
  status: 'Arrived', migrationReviewStatus: 'OK',
  createdAt: '2026-12-30T03:17:33.804Z', updatedAt: '2026-12-30T03:32:19.317Z', recordVersion: 2, auditEvents: [],
};

const arrivedText = buildIttBusTeamsUpdate(base);
check('direction line', arrivedText.includes('Direction: Alpha -> Charlie'));
check('trip and bus line', arrivedText.includes('Trip: ITT-004 | Bus: 543'));
check('cabin total line', arrivedText.includes('Total Passengers: 10 (F 0 J 0 W 0 Y 10)'), arrivedText);
check('release line', arrivedText.includes('Released At: 07:17 by ALI'));
check('arrival line', arrivedText.includes('Arrived At: 07:32 by ALI | Duration: 15m'), arrivedText);
check('escort line', arrivedText.includes('Escorted By: KHAN'));
check('note line', arrivedText.includes('Note: PAX RUSH TO GATE BY KHAN'));
check('status line last', arrivedText.trim().endsWith('Status: Arrived'));

const inTransit: IttBusTrip = {
  ...base, tripId: 'ITT-005', status: 'In Transit', arrivalTimestamp: '', receivedBy: '', escortedBy: '', arrivalNote: '',
};
const transitText = buildIttBusTeamsUpdate(inTransit);
check('in transit pending', transitText.includes('Arrived At: Pending'));
check('in transit has no escort', !transitText.includes('Escorted By'));
check('in transit has no note', !transitText.includes('Note:'));
check('in transit status last', transitText.trim().endsWith('Status: In Transit'));

const oldTrip: IttBusTrip = {
  internalId: 'trip-2', tripId: 'ITT-003', busNumber: '400', fromArea: 'A', toArea: 'C', route: 'Alpha -> Charlie',
  operationalDate: '', inboundFlight: '', outboundFlight: 'EK69', destination: '', gate: '',
  passengerCount: 12, linkedConnectionIds: [], dispatchPaxSnapshot: 12,
  releaseTimestamp: '2026-12-29T12:31:20.067Z', arrivalTimestamp: '',
  releasedBy: 'ALI', receivedBy: '', status: 'In Transit', migrationReviewStatus: 'OK',
  createdAt: '2026-12-29T12:31:20.067Z', updatedAt: '2026-12-29T12:31:20.067Z', recordVersion: 1, auditEvents: [],
};
const oldText = buildIttBusTeamsUpdate(oldTrip);
check('old trip total without parentheses', oldText.includes('Total Passengers: 12') && !oldText.includes('Total Passengers: 12 ('), oldText);
check('old trip has no undefined or NaN', !oldText.includes('undefined') && !oldText.includes('NaN'), oldText);
check('missing inbound prints dash', oldText.includes('Inbound Flight: -'));

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
