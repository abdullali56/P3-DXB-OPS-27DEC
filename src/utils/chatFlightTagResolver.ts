import { DxbRawFlight } from '../types/flight';

export interface ChatFlightTagResult {
  flightTag?: string;
  standTag?: string;
  gateTag?: string;
  matchedFlight?: DxbRawFlight;
}

const FLIGHT_NUMBER_REGEX = /\b([A-Z]{2,3})\s?(\d{1,4}[A-Z]?)\b/g;

export function normalizeFlightNumber(value?: string): string {
  return (value || '').replace(/\s+/g, '').trim().toUpperCase();
}

export function extractFlightNumbers(text: string): string[] {
  const matches = text.toUpperCase().matchAll(FLIGHT_NUMBER_REGEX);
  const numbers: string[] = [];

  for (const match of matches) {
    const number = normalizeFlightNumber(`${match[1]}${match[2]}`);
    if (!numbers.includes(number)) {
      numbers.push(number);
    }
  }

  return numbers;
}

export function resolveChatFlightTags(
  text: string,
  liveFlights: DxbRawFlight[] = []
): ChatFlightTagResult {
  const candidates = extractFlightNumbers(text);

  for (const candidate of candidates) {
    const matchedFlight = liveFlights.find(
      (flight) => normalizeFlightNumber(flight.flightNumber) === candidate
    );

    if (matchedFlight) {
      return {
        flightTag: matchedFlight.flightNumber,
        standTag: matchedFlight.aircraftParkingPosition || undefined,
        gateTag: matchedFlight.gateNumber || undefined,
        matchedFlight,
      };
    }
  }

  return {};
}
