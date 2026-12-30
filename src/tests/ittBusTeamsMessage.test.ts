import {
  buildIttBusTeamsUpdate,
  buildIttRushAlert,
  buildIttT2Update,
  buildIttShiftHandover,
} from '../utils/ittBusTeamsMessage';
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

// Rush alert
const rushCritical = buildIttRushAlert(inTransit, 'Critical', 12);
check('rush critical header', rushCritical.startsWith('CRITICAL ITT CONNECTION'), rushCritical);
check('rush remaining 12 min', rushCritical.includes('Remaining Connection: 12 min'), rushCritical);
check('rush outbound and direction', rushCritical.includes('Outbound: EK 583') && rushCritical.includes('Direction: Alpha -> Charlie'));
const rushUnknown = buildIttRushAlert(inTransit, 'Rush', null);
check('rush header for Rush', rushUnknown.startsWith('ITT RUSH CONNECTION'), rushUnknown);
check('rush unknown remaining', rushUnknown.includes('Remaining Connection: Unknown'), rushUnknown);
const oldRush = buildIttRushAlert(oldTrip, 'Normal', null);
check('old rush no undefined or NaN', !oldRush.includes('undefined') && !oldRush.includes('NaN'), oldRush);

// T2 update
const t2Trip: IttBusTrip = { ...base, tripId: 'ITT-030', toArea: 'T2', outboundFlight: 'FZ 102', t2Verified: true };
const t2Text = buildIttT2Update(t2Trip);
check('T2 update header', t2Text.startsWith('ITT TERMINAL 2 TRANSFER UPDATE'), t2Text);
check('T2 update outbound FZ', t2Text.includes('Outbound (FZ): FZ 102'), t2Text);
check('T2 update pax breakdown', t2Text.includes('PAX: 10 (F 0 J 0 W 0 Y 10)'), t2Text);
check('T2 update has no escort or note', !t2Text.includes('Escorted By') && !t2Text.includes('Note:'), t2Text);
check('T2 update arrived line', t2Text.includes('Arrived: 07:32 by ALI | Duration: 15m'), t2Text);
const oldT2 = buildIttT2Update({ ...oldTrip, tripId: 'ITT-031' });
check('old T2 update no undefined or NaN', !oldT2.includes('undefined') && !oldT2.includes('NaN') && oldT2.includes('Arrived: Pending'), oldT2);

// Shift handover
const handover = buildIttShiftHandover([base, inTransit], 'ALI', '2026-12-30T06:00:00.000Z');
check('handover header', handover.startsWith('ITT BUS SHIFT HANDOVER'), handover);
check('handover released 2', handover.includes('Released: 2'), handover);
check('handover arrived 1', handover.includes('Arrived: 1'), handover);
check('handover in transit 1', handover.includes('In Transit: 1'), handover);
check('handover lists both trip IDs', handover.includes('ITT-004') && handover.includes('ITT-005'), handover);
check('handover trip line', handover.includes('ITT-004 | 543 | Alpha -> Charlie | EK 523 / EK 583 | 10 PAX | Arrived'), handover);
check('handover date and shift', handover.includes('Date: 2026-12-30 (GST) | Shift: Morning'), handover);
const emptyHandover = buildIttShiftHandover([], 'ALI', '2026-12-30T06:00:00.000Z');
check('empty handover safe', !emptyHandover.includes('undefined') && !emptyHandover.includes('NaN') && emptyHandover.includes('Released: 0'), emptyHandover);
const oldHandover = buildIttShiftHandover([oldTrip], 'ALI', '2026-12-30T06:00:00.000Z');
check('old handover no undefined or NaN', !oldHandover.includes('undefined') && !oldHandover.includes('NaN'), oldHandover);

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
