/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  canonicalGateKey,
  getCharlieSubAreaForGate,
  resolveArrivalDisplayArea,
  normalizeSelectedArrivalAreas,
} from '../utils/arrivalSubArea';
import {
  DEFAULT_ARRIVAL_MAPPINGS,
  DEFAULT_REMOTE_DEPARTURE_GATES,
  StandGateStore,
} from '../utils/standGateStore';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${message}`);
    throw new Error(message);
  }
  console.log(`✅ ${message}`);
}

console.log('\n======================================================');
console.log('DXB OPS — CHARLIE CC / CA ARRIVAL SUB-AREA TESTS');
console.log('======================================================\n');

const CC_GATES = ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08', 'C09', 'C10', 'C11', 'C12', 'C13', 'C14'];
const CA_GATES = ['C16', 'C17', 'C18', 'C19', 'C20', 'C21', 'C22', 'C23'];
const EXCLUDED = ['C12A', 'C15', 'C15A'];

CC_GATES.forEach((gate) => {
  const r = getCharlieSubAreaForGate(gate, DEFAULT_ARRIVAL_MAPPINGS);
  assert(r.subArea === 'Charlie CC' && !r.reviewRequired, `${gate} classifies as Charlie CC`);
});
CA_GATES.forEach((gate) => {
  const r = getCharlieSubAreaForGate(gate, DEFAULT_ARRIVAL_MAPPINGS);
  assert(r.subArea === 'Charlie CA' && !r.reviewRequired, `${gate} classifies as Charlie CA`);
});
EXCLUDED.forEach((gate) => {
  const r = getCharlieSubAreaForGate(gate, DEFAULT_ARRIVAL_MAPPINGS);
  assert(r.subArea === undefined && r.reviewRequired, `${gate} stays excluded and needs mapping review`);
});

assert(canonicalGateKey('C1') === 'C1' && canonicalGateKey('C01') === 'C1', 'C1 and C01 share one canonical key');
assert(canonicalGateKey('C12A') === 'C12A' && canonicalGateKey('C12A') !== canonicalGateKey('C12'), 'C12A stays separate from C12');
assert(canonicalGateKey('C15A') === 'C15A' && canonicalGateKey('C15A') !== canonicalGateKey('C15'), 'C15A stays separate from C15');
assert(getCharlieSubAreaForGate('C1', DEFAULT_ARRIVAL_MAPPINGS).subArea === 'Charlie CC', 'C1 resolves to Charlie CC (existing zero-padding normalization)');

assert(
  EXCLUDED.every((g) => DEFAULT_REMOTE_DEPARTURE_GATES.some((d) => canonicalGateKey(d) === canonicalGateKey(g))),
  'C12A, C15 and C15A are remote departure gates'
);
const all22 = [...CC_GATES, ...CA_GATES];
assert(
  all22.every((g) => !DEFAULT_REMOTE_DEPARTURE_GATES.some((d) => canonicalGateKey(d) === canonicalGateKey(g))),
  'No confirmed Charlie arrival gate is in the remote departure gate list'
);
assert(
  DEFAULT_ARRIVAL_MAPPINGS.filter((m) => m.area === 'Charlie').length === 22,
  'Operational Settings has exactly 22 authorized Charlie arrival mappings (unchanged)'
);
const c12 = DEFAULT_ARRIVAL_MAPPINGS.find((m) => canonicalGateKey(m.gate) === 'C12');
assert(Boolean(c12 && c12.stand === 'B06'), 'C12 stays mapped to Stand B06');

// Flight-level classification: gate comes from the mapping when the feed gate is empty.
const standF02 = resolveArrivalDisplayArea({ aircraftParkingPosition: 'F02', gateNumber: '' }, DEFAULT_ARRIVAL_MAPPINGS);
assert(standF02.area === 'Charlie CC' && standF02.mappedGate === 'C01', 'Stand F02 (no feed gate) classifies as Charlie CC via mapped gate C01');

const standB09 = resolveArrivalDisplayArea({ aircraftParkingPosition: 'B09', gateNumber: '' }, DEFAULT_ARRIVAL_MAPPINGS);
assert(standB09.area === 'Charlie CA' && standB09.mappedGate === 'C16', 'Stand B09 (no feed gate) classifies as Charlie CA via mapped gate C16');

const gateOnly = resolveArrivalDisplayArea({ aircraftParkingPosition: '', gateNumber: 'C23' }, DEFAULT_ARRIVAL_MAPPINGS);
assert(gateOnly.area === 'Charlie CA' && gateOnly.mappedGate === 'C23', 'Gate C23 alone classifies as Charlie CA');

const c12Flight = resolveArrivalDisplayArea({ aircraftParkingPosition: 'B06', gateNumber: 'C12' }, DEFAULT_ARRIVAL_MAPPINGS);
assert(c12Flight.area === 'Charlie CC', 'C12 flight classifies as Charlie CC');

// Conflicting arrival: a Charlie stand flight that carries an excluded remote departure gate.
const conflict = resolveArrivalDisplayArea({ aircraftParkingPosition: 'B01', gateNumber: 'C15' }, DEFAULT_ARRIVAL_MAPPINGS);
assert(conflict.reviewRequired && conflict.area === 'Charlie', 'Arrival with excluded gate C15 is flagged for mapping review and stays parent Charlie');

const alphaFlight = resolveArrivalDisplayArea({ aircraftParkingPosition: 'A05', gateNumber: 'A1' }, DEFAULT_ARRIVAL_MAPPINGS);
assert(alphaFlight.area === 'Alpha' && !alphaFlight.reviewRequired, 'Alpha flight stays Alpha');

const unmapped = resolveArrivalDisplayArea({ aircraftParkingPosition: 'ZZZ99', gateNumber: 'Z99' }, DEFAULT_ARRIVAL_MAPPINGS);
assert(unmapped.area === 'Unmapped', 'Unknown flight stays Unmapped');

// Saved preference migration.
const migrated = normalizeSelectedArrivalAreas(['Alpha', 'Charlie']);
assert(migrated.join(',') === 'Alpha,Charlie CC,Charlie CA', 'Saved ["Alpha","Charlie"] loads as Alpha + CC + CA');
const migratedDup = normalizeSelectedArrivalAreas(['Charlie', 'Charlie CC']);
assert(migratedDup.join(',') === 'Charlie CC,Charlie CA', 'No duplicate sub-area after migration');
assert(normalizeSelectedArrivalAreas([]).length === 0, 'Empty selection stays ALL');
assert(normalizeSelectedArrivalAreas(['Remote']).join(',') === 'Remote', 'Remote selection unchanged');

// Mapping sync: moving a Charlie gate out of area Charlie in the shared store updates classification.
const mappingsMoveC01 = DEFAULT_ARRIVAL_MAPPINGS.map((m) =>
  canonicalGateKey(m.gate) === canonicalGateKey('C01') ? { ...m, area: 'Alpha' as const } : m
);
StandGateStore.applyServerMappings({ arrivalMappings: mappingsMoveC01, version: 999999 });
const afterSync = getCharlieSubAreaForGate('C01');
assert(afterSync.subArea === undefined, 'After mapping sync moves C01 out of Charlie, C01 is no longer Charlie CC');
const afterSyncC02 = getCharlieSubAreaForGate('C02');
assert(afterSyncC02.subArea === 'Charlie CC', 'After mapping sync, C02 still classifies as Charlie CC');
StandGateStore.applyServerMappings({ arrivalMappings: DEFAULT_ARRIVAL_MAPPINGS, version: 1000000 });
assert(getCharlieSubAreaForGate('C01').subArea === 'Charlie CC', 'Restored mappings classify C01 as Charlie CC again');

console.log('\n======================================================');
console.log('🎉 ALL CHARLIE CC / CA ARRIVAL SUB-AREA TESTS PASSED');
console.log('======================================================\n');
