/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Charlie arrival sub-area classification for the Arrivals Live Feed only.
 *
 * The parent arrival area stays "Charlie" in Operational Settings and in
 * resolveArrivalMapping(). This helper derives the display sub-area
 * (Charlie CC: C01-C14, Charlie CA: C16-C23) from the live authorized
 * arrival mappings. It never edits mappings, stands, or flight records.
 */

import { ArrivalArea } from '../types/flight';
import { resolveArrivalMapping, normalizeIdentifier } from './standGateMapping';
import { StandGateStore, StandGateMappingItem } from './standGateStore';

export type CharlieSubArea = 'Charlie CC' | 'Charlie CA';
export type ArrivalDisplayArea = ArrivalArea | 'Unmapped' | CharlieSubArea;

/** Remote departure gates. They stay out of the Charlie arrival sub-areas. */
export const EXCLUDED_CHARLIE_ARRIVAL_GATES = ['C12A', 'C15', 'C15A'] as const;

const EXCLUDED_KEYS = new Set<string>(
  EXCLUDED_CHARLIE_ARRIVAL_GATES.map((g) => canonicalGateKey(g))
);

/**
 * Exact gate key with zero padding removed, e.g. "C1" and "C01" -> "C1".
 * Meaningful suffixes are preserved, e.g. "C12A" -> "C12A".
 * Never use getNormalizationKeys() here: it strips suffixes and merges C12A with C12.
 */
export function canonicalGateKey(raw?: string): string {
  const norm = normalizeIdentifier(raw || '');
  if (!norm) return '';
  const m = norm.match(/^([A-Z]+)0*(\d+)([A-Z]*)$/);
  if (m) {
    return `${m[1]}${parseInt(m[2], 10)}${m[3]}`;
  }
  return norm;
}

/**
 * Classify one gate against the live authorized Charlie arrival mappings.
 * Returns no sub-area when the gate is not an authorized Charlie arrival gate.
 */
export function getCharlieSubAreaForGate(
  gateRaw: string | undefined,
  mappings: StandGateMappingItem[] = StandGateStore.getState().arrivalMappings
): { subArea?: CharlieSubArea; reviewRequired: boolean } {
  const key = canonicalGateKey(gateRaw);
  if (!key) return { reviewRequired: false };

  if (EXCLUDED_KEYS.has(key)) {
    return { reviewRequired: true };
  }

  const authorizedCharlieKeys = new Set<string>();
  mappings.forEach((m) => {
    if (m.area !== 'Charlie') return;
    const k = canonicalGateKey(m.gate);
    if (k) authorizedCharlieKeys.add(k);
  });

  if (!authorizedCharlieKeys.has(key)) {
    return { reviewRequired: false };
  }

  const numMatch = key.match(/^C(\d+)$/);
  if (!numMatch) {
    return { reviewRequired: true };
  }
  const num = parseInt(numMatch[1], 10);
  if (num >= 1 && num <= 14) return { subArea: 'Charlie CC', reviewRequired: false };
  if (num >= 16 && num <= 23) return { subArea: 'Charlie CA', reviewRequired: false };
  return { reviewRequired: true };
}

/**
 * Resolve the Arrivals Live Feed display area for one flight.
 * Parent area comes from resolveArrivalMapping (never changed here).
 * Charlie flights are split into CC / CA using the resolved gate only.
 */
export function resolveArrivalDisplayArea(
  flight: { aircraftParkingPosition?: string; gateNumber?: string; aircraftTerminal?: string },
  mappings: StandGateMappingItem[] = StandGateStore.getState().arrivalMappings
): { area: ArrivalDisplayArea; mappedGate: string; reviewRequired: boolean } {
  const mapping = resolveArrivalMapping(
    flight.aircraftParkingPosition,
    flight.gateNumber,
    flight.aircraftTerminal
  );
  const parentArea = (mapping.arrivalArea || 'Unmapped') as ArrivalDisplayArea;
  const resolvedGate = normalizeIdentifier(
    mapping.mappedGate || mapping.gate || flight.gateNumber || ''
  );

  // An arrival that carries an excluded remote departure gate needs mapping review.
  if (EXCLUDED_KEYS.has(canonicalGateKey(flight.gateNumber))) {
    return { area: parentArea, mappedGate: resolvedGate || normalizeIdentifier(flight.gateNumber), reviewRequired: true };
  }

  if (parentArea === 'Charlie') {
    const result = getCharlieSubAreaForGate(resolvedGate, mappings);
    return {
      area: result.subArea ?? 'Charlie',
      mappedGate: resolvedGate,
      reviewRequired: result.reviewRequired,
    };
  }

  // Gate-only arrival (no stand). A Charlie gate name can collide with a remote
  // stand name (C18-C23). The authorized Charlie gate mapping decides CC or CA.
  const hasStand = Boolean(normalizeIdentifier(flight.aircraftParkingPosition || ''));
  if (!hasStand && flight.gateNumber) {
    const gateOnly = getCharlieSubAreaForGate(flight.gateNumber, mappings);
    if (gateOnly.subArea) {
      return {
        area: gateOnly.subArea,
        mappedGate: canonicalGateKey(flight.gateNumber),
        reviewRequired: false,
      };
    }
  }

  return { area: parentArea, mappedGate: resolvedGate, reviewRequired: false };
}

/**
 * Expand a saved "Charlie" selection into both sub-areas. Other areas stay
 * as saved. Used when loading saved Arrival Area preferences.
 */
export function normalizeSelectedArrivalAreas(areas: string[]): ArrivalDisplayArea[] {
  const out: ArrivalDisplayArea[] = [];
  const add = (value: string) => {
    if (!out.includes(value as ArrivalDisplayArea)) {
      out.push(value as ArrivalDisplayArea);
    }
  };
  (Array.isArray(areas) ? areas : []).forEach((raw) => {
    if (typeof raw !== 'string' || !raw.trim()) return;
    if (raw === 'Charlie') {
      add('Charlie CC');
      add('Charlie CA');
      return;
    }
    add(raw);
  });
  return out;
}
