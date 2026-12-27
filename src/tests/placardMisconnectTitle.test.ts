import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolvePlacardTitleAfterEdit } from '../components/placard/forms/PlacardGridTableForm';
import { PlacardPreview } from '../components/placard/PlacardPreview';
import { DestinationLookupService } from '../services/DestinationLookupService';
import type { FlightPlacardEntry, PlacardFormState } from '../types/placard';

const makeFlight = (overrides: Partial<FlightPlacardEntry> = {}): FlightPlacardEntry => ({
  airlineCode: 'EK',
  flightNumber: 'EK600',
  destinationCode: '',
  fullDestination: '',
  gate: 'C10',
  passengerInfo: 'Y2',
  ...overrides,
});

const makeState = (overrides: Partial<PlacardFormState> = {}): PlacardFormState => ({
  inboundFlight: 'EK184',
  placardType: 'CONNECTIONS',
  headerTitle: 'CONNECTIONS',
  remarks: '',
  flights: [makeFlight()],
  passengerName: '',
  passengerTitle: '',
  ...overrides,
});

console.log('Running MISCONNECT title preservation tests...');

// 1. Manual MISCONNECT stays MISCONNECT across single, paired, and separator inputs
const manualMisconnect = makeState({ placardType: 'MISCONNECT', headerTitle: 'MISCONNECT' });
for (const code of ['KHI', 'HYD', 'KHI//HYD', 'KHI/HYD', 'KHI-HYD', 'KHI,HYD', 'KHI HYD']) {
  const result = resolvePlacardTitleAfterEdit(
    manualMisconnect,
    [makeFlight({ destinationCode: code, fullDestination: DestinationLookupService.lookup(code) })],
    { allowAutoDetect: true }
  );
  assert.equal(result.placardType, 'MISCONNECT', `placardType stays MISCONNECT for "${code}"`);
  assert.equal(result.headerTitle, 'MISCONNECT', `headerTitle stays MISCONNECT for "${code}"`);
}

// 2. Destination lookup still resolves KHI//HYD properly
assert.equal(
  DestinationLookupService.lookup('KHI//HYD'),
  'KARACHI // HYDERABAD',
  'DestinationLookupService.lookup still resolves KHI//HYD'
);

// 3. Non-destination edits (flight number, destination text, gate, pax, reorder) keep MISCONNECT
const afterNonDestEdit = resolvePlacardTitleAfterEdit(
  manualMisconnect,
  [makeFlight({ flightNumber: 'EK606', destinationCode: 'KHI/HYD', fullDestination: 'KARACHI' })],
  { allowAutoDetect: false }
);
assert.equal(afterNonDestEdit.placardType, 'MISCONNECT');
assert.equal(afterNonDestEdit.headerTitle, 'MISCONNECT');

// 4. Empty headerTitle while placardType is MISCONNECT restores MISCONNECT title safely
const misconnectEmptyTitle = resolvePlacardTitleAfterEdit(
  makeState({ placardType: 'MISCONNECT', headerTitle: '' }),
  [makeFlight({ destinationCode: 'KHI HYD' })],
  { allowAutoDetect: true }
);
assert.equal(misconnectEmptyTitle.placardType, 'MISCONNECT');
assert.equal(misconnectEmptyTitle.headerTitle, 'MISCONNECT');

// 5. Removing/reordering rows preserves manual MISCONNECT
const reorderedFlights = [
  makeFlight({ flightNumber: 'EK526', destinationCode: 'HYD', fullDestination: 'HYDERABAD' }),
  makeFlight({ flightNumber: 'EK600', destinationCode: 'KHI', fullDestination: 'KARACHI' }),
];
const afterReorder = resolvePlacardTitleAfterEdit(manualMisconnect, reorderedFlights, {
  allowAutoDetect: false,
});
assert.equal(afterReorder.placardType, 'MISCONNECT');
assert.equal(afterReorder.headerTitle, 'MISCONNECT');

const afterRemove = resolvePlacardTitleAfterEdit(manualMisconnect, [reorderedFlights[0]], {
  allowAutoDetect: true,
});
assert.equal(afterRemove.placardType, 'MISCONNECT');
assert.equal(afterRemove.headerTitle, 'MISCONNECT');

// 6. Manual selection of another placard type (e.g. RUSH CONNECTION or custom title) is preserved
const manualRush = makeState({ placardType: 'RUSH CONNECTION', headerTitle: 'RUSH CONNECTION' });
const afterRushDest = resolvePlacardTitleAfterEdit(
  manualRush,
  [makeFlight({ destinationCode: 'KHI//HYD' })],
  { allowAutoDetect: true }
);
assert.equal(afterRushDest.placardType, 'RUSH CONNECTION');
assert.equal(afterRushDest.headerTitle, 'RUSH CONNECTION');

// 7. Automatic detection STILL works from default CONNECTIONS mode on destination entry
const defaultConnections = makeState({ placardType: 'CONNECTIONS', headerTitle: 'CONNECTIONS' });
assert.equal(
  resolvePlacardTitleAfterEdit(defaultConnections, [makeFlight({ destinationCode: 'KHI//HYD' })], {
    allowAutoDetect: true,
  }).placardType,
  'MISCONNECT'
);
assert.equal(
  resolvePlacardTitleAfterEdit(defaultConnections, [makeFlight({ destinationCode: 'KHI/HYD' })], {
    allowAutoDetect: true,
  }).placardType,
  'RUSH CONNECTION'
);
assert.equal(
  resolvePlacardTitleAfterEdit(defaultConnections, [makeFlight({ destinationCode: 'KHI-HYD' })], {
    allowAutoDetect: true,
  }).placardType,
  'INTERCEPT RUSH'
);
assert.equal(
  resolvePlacardTitleAfterEdit(defaultConnections, [makeFlight({ destinationCode: 'KHI,HYD' })], {
    allowAutoDetect: true,
  }).placardType,
  'CONNECTION'
);
assert.equal(
  resolvePlacardTitleAfterEdit(defaultConnections, [makeFlight({ destinationCode: 'KHI HYD' })], {
    allowAutoDetect: true,
  }).placardType,
  'CONNECTION'
);

// Non-destination edits from default CONNECTIONS must NOT auto-switch
assert.equal(
  resolvePlacardTitleAfterEdit(defaultConnections, [makeFlight({ destinationCode: 'KHI//HYD' })], {
    allowAutoDetect: false,
  }).placardType,
  'CONNECTIONS'
);

// 8. PlacardPreview renders MISCONNECT in BOTH live preview and print mode even with separator codes
for (const code of ['KHI', 'HYD', 'KHI//HYD', 'KHI/HYD', 'KHI,HYD', 'KHI HYD', 'KHI-HYD']) {
  const misconnectState = makeState({
    placardType: 'MISCONNECT',
    headerTitle: 'MISCONNECT',
    flights: [
      makeFlight({
        flightNumber: 'EK600',
        destinationCode: code,
        fullDestination: DestinationLookupService.lookup(code),
        gate: 'C10',
      }),
    ],
  });

  for (const isPrintVersion of [false, true]) {
    const html = renderToStaticMarkup(
      React.createElement(PlacardPreview, {
        mode: 'GRID_TABLE',
        state: misconnectState,
        isPrintVersion,
      })
    );
    const label = isPrintVersion ? 'print' : 'preview';
    assert.ok(html.includes('MISCONNECT'), `PlacardPreview (${label}) shows MISCONNECT for "${code}"`);
    assert.ok(!html.includes('GATE C10'), `PlacardPreview (${label}) hides gate in MISCONNECT for "${code}"`);
  }
}

// 9. Switching manually to CONNECTIONS renders CONNECTIONS in preview/print
const switchedToConnections = makeState({
  placardType: 'CONNECTIONS',
  headerTitle: 'CONNECTIONS',
  flights: [
    makeFlight({
      flightNumber: 'EK600',
      destinationCode: 'KHI',
      fullDestination: 'KARACHI',
      gate: 'C10',
    }),
  ],
});
const connectionsHtml = renderToStaticMarkup(
  React.createElement(PlacardPreview, {
    mode: 'GRID_TABLE',
    state: switchedToConnections,
    isPrintVersion: false,
  })
);
assert.ok(connectionsHtml.includes('CONNECTIONS'), 'Switching to CONNECTIONS renders CONNECTIONS');
assert.ok(connectionsHtml.includes('C10'), 'Switching to CONNECTIONS restores gate display');

console.log('ALL MISCONNECT title preservation tests passed!');
