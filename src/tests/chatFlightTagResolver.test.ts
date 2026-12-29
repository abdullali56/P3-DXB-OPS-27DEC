import assert from 'node:assert/strict';
import { DxbRawFlight } from '../types/flight';
import {
  normalizeFlightNumber,
  extractFlightNumbers,
  resolveChatFlightTags,
} from '../utils/chatFlightTagResolver';

const flights: DxbRawFlight[] = [
  {
    aodbUniqueField: '1',
    flightNumber: 'EK 184',
    airlineCode_iata: 'EK',
    airlineName: 'Emirates',
    arrivalDepartureFlag: 'A',
    aircraftParkingPosition: 'B10',
    gateNumber: 'A12',
  },
  {
    aodbUniqueField: '2',
    flightNumber: 'FZ1290',
    airlineCode_iata: 'FZ',
    airlineName: 'flydubai',
    arrivalDepartureFlag: 'D',
    aircraftParkingPosition: 'D11',
    gateNumber: 'D03',
  },
];

assert.equal(normalizeFlightNumber('ek 184'), 'EK184');
assert.deepEqual(extractFlightNumbers('Flight EK 184 arrived at stand B10 gate A12'), ['EK184']);
assert.deepEqual(extractFlightNumbers('EK184 and FZ1290'), ['EK184', 'FZ1290']);

const arrival = resolveChatFlightTags('EK 184 arrival details', flights);
assert.equal(arrival.flightTag, 'EK 184');
assert.equal(arrival.standTag, 'B10');
assert.equal(arrival.gateTag, 'A12');

const departure = resolveChatFlightTags('Departure FZ1290 is ready', flights);
assert.equal(departure.flightTag, 'FZ1290');
assert.equal(departure.standTag, 'D11');
assert.equal(departure.gateTag, 'D03');

const noMatch = resolveChatFlightTags('Flight EK999 is not in the feed', flights);
assert.deepEqual(noMatch, {});

console.log('--- CHAT FLIGHT TAG RESOLVER TESTS PASSED ---');
