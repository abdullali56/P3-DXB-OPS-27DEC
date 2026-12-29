/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ActionPlanRecord, ECCValidationReport } from '../types/eccOperations';
import {
  ActionPlanImportCounts,
  ActionPlanImportItem,
  ActionPlanImportOutcome,
  ActionPlanImportPlan,
  ActionPlanStagingRecord,
} from '../types/actionPlanImport';
import { DxbRawFlight } from '../types/flight';
import {
  generateDuplicateKey,
  getGstTimestamp,
  isAlphaGate,
  isEchoGateOrStand,
  isValidDxbGate,
  normalizeFlightNumber,
} from '../services/eccOperationsService';

export interface PlanActionPlanImportOptions {
  liveFlights: DxbRawFlight[];
  /** 'always' = paste behavior (a duplicate key is updated without asking). */
  mode: 'confirmed' | 'always';
  /** Apply UPDATE items (only used in confirmed mode). */
  includeUpdates: boolean;
  /** Replace all existing records (paste "replace" mode). */
  replaceExisting?: boolean;
  nowMs?: () => number;
}

const CHANGED_FIELDS = [
  'sta',
  'etaAta',
  'inboundBayGate',
  'std',
  'etdCtd',
  'outboundBayGate',
  'classF',
  'classJ',
  'classW',
  'classY',
  'paxCount',
  'bags',
  'connTime',
  'statusText',
  'remarks',
] as const;

function gatePart(gateOrBayGate: string | undefined): string {
  const clean = String(gateOrBayGate || '').trim();
  if (!clean) return '';
  const parts = clean.split('/');
  return (parts[parts.length - 1] || '').trim().toUpperCase();
}

/** Live feed gate for a flight on an ISO date, if the feed has one. */
export function liveGateForLeg(liveFlights: DxbRawFlight[], flight: string, isoDate: string): string | undefined {
  const target = normalizeFlightNumber(flight);
  if (!target) return undefined;
  for (const f of liveFlights || []) {
    if (!f) continue;
    if (normalizeFlightNumber(f.flightNumber) !== target) continue;
    const iso =
      f.scheduledoffblockTime ||
      f.estimatedOffBlockTime ||
      f.actualOffBlockTime ||
      f.scheduledOnblockTime ||
      f.estimatedOnBlockTime ||
      f.actualOnBlockTime ||
      '';
    if (iso && !String(iso).startsWith(isoDate)) continue;
    const gate = (f.gateNumber || '').trim();
    if (gate) return gate;
  }
  return undefined;
}

function emptyReport(): ECCValidationReport {
  return {
    id: `VR-${Date.now()}`,
    generatedAtGst: getGstTimestamp(),
    auditType: 'ACTION_PLAN',
    totalEvaluated: 0,
    validRecords: 0,
    warningRecords: 0,
    invalidRecords: 0,
    missingFlightNumbers: [],
    invalidOutboundFlights: [],
    invalidGates: [],
    duplicateConnections: [],
    missingPassengerCounts: [],
    invalidConnectionTimes: [],
    recommendations: [],
  };
}

/**
 * Plans an Action Plan import without saving anything.
 * Runs the same checks, duplicate key and field updates as the paste import.
 */
export function planActionPlanImport(
  records: ActionPlanStagingRecord[],
  existingPlans: ActionPlanRecord[],
  options: PlanActionPlanImportOptions
): ActionPlanImportPlan {
  const existing = options.replaceExisting ? [] : existingPlans;
  const updatedList: ActionPlanRecord[] = [...existing];
  const items: ActionPlanImportItem[] = [];
  const duplicateKeys: ActionPlanImportPlan['duplicateKeys'] = [];
  const report = emptyReport();
  report.totalEvaluated = records.length;
  const now = options.nowMs || Date.now;
  let duplicatesPrevented = 0;
  let newCreated = 0;
  let recordsUpdated = 0;

  // Keys already seen in this batch (same file).
  const batchSeen = new Map<string, { record: ActionPlanRecord; rowNumber: number }>();

  for (let index = 0; index < records.length; index++) {
    const staging = records[index];
    const input = staging.record;
    const recordId = input.id || `AP-${now()}-${index}`;
    const inbound = normalizeFlightNumber(input.inboundFlight || '');
    const outbound = normalizeFlightNumber(input.outboundFlight || '');
    const date = input.date || new Date(now()).toISOString().split('T')[0];
    const destination = (input.destination || '').toUpperCase().trim();
    const paxCount = Number(input.paxCount) || 0;
    const rushPax = Number(input.rushPax) || 0;
    const specialAssistance = input.specialAssistance || 'NONE';
    const inboundGate = input.inboundGate || '';
    const outboundGate = input.outboundGate || '';

    const issues: string[] = [];
    const reasons: string[] = [];

    // 1. Missing Flight Numbers
    if (!inbound) {
      report.missingFlightNumbers.push({
        recordId,
        description: `Row ${index + 1}: Inbound flight number is empty or malformatted.`,
      });
      issues.push('Missing Inbound Flight Number');
    }

    // 2. Invalid Outbound Flights
    if (!outbound) {
      report.invalidOutboundFlights.push({
        recordId,
        flightNumber: '',
        reason: `Row ${index + 1}: Outbound connecting flight number is missing.`,
      });
      issues.push('Missing Outbound Flight Number');
    } else if (!/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(outbound)) {
      report.invalidOutboundFlights.push({
        recordId,
        flightNumber: outbound,
        reason: `Row ${index + 1}: Outbound flight "${outbound}" does not match IATA standard designator.`,
      });
      issues.push('Invalid Outbound Flight Format');
    }

    // 3. Invalid Gates
    if (outboundGate && !isValidDxbGate(outboundGate)) {
      report.invalidGates.push({
        recordId,
        flightNumber: outbound,
        gate: outboundGate,
        reason: `Outbound Gate "${outboundGate}" does not match recognized DXB terminal gate schemas (A, B, C, D, F, E).`,
      });
      issues.push(`Invalid Outbound Gate (${outboundGate})`);
    }
    if (inboundGate && !isValidDxbGate(inboundGate)) {
      report.invalidGates.push({
        recordId,
        flightNumber: inbound,
        gate: inboundGate,
        reason: `Inbound Gate "${inboundGate}" does not match recognized DXB terminal gate schemas.`,
      });
      issues.push(`Invalid Inbound Gate (${inboundGate})`);
    }

    // 4. Missing Passenger Counts
    if (paxCount <= 0) {
      report.missingPassengerCounts.push({
        recordId,
        flightNumber: inbound,
        details: `Row ${index + 1}: Passenger count is zero or unspecified.`,
      });
      issues.push('Missing Passenger Count');
    }

    // 5. Invalid Connection Times
    let connectionMinutes = input.connectionMinutes;
    if (!connectionMinutes && input.inboundEta && input.outboundEtd) {
      const [inH, inM] = input.inboundEta.split(':').map(Number);
      const [outH, outM] = input.outboundEtd.split(':').map(Number);
      if (!isNaN(inH) && !isNaN(outH)) {
        let diff = outH * 60 + outM - (inH * 60 + inM);
        if (diff < 0) diff += 24 * 60;
        connectionMinutes = diff;
      }
    }
    if (connectionMinutes !== undefined) {
      if (connectionMinutes < 45) {
        report.invalidConnectionTimes.push({
          recordId,
          inbound,
          outbound,
          diffMinutes: connectionMinutes,
          reason: `Connection window ${connectionMinutes}m is below DXB Minimum Connect Time (MCT 60m / Critical <45m).`,
        });
        issues.push(`Critical MCT Breach (${connectionMinutes}m)`);
      } else if (connectionMinutes > 24 * 60) {
        report.invalidConnectionTimes.push({
          recordId,
          inbound,
          outbound,
          diffMinutes: connectionMinutes,
          reason: `Connection window exceeds maximum operational transit limit (24 hours).`,
        });
        issues.push('Transit Exceeds 24 Hours');
      }
    }

    const legacyStatus: 'VALID' | 'WARNING' | 'INVALID' =
      issues.length === 0
        ? 'VALID'
        : report.missingFlightNumbers.some((m) => m.recordId === recordId) ||
          report.invalidOutboundFlights.some((m) => m.recordId === recordId)
        ? 'INVALID'
        : 'WARNING';

    if (legacyStatus === 'VALID') report.validRecords++;
    else if (legacyStatus === 'WARNING') report.warningRecords++;
    else report.invalidRecords++;

    const dupKey = generateDuplicateKey(inbound, outbound, date, destination);
    const exIdx = updatedList.findIndex(
      (item) => generateDuplicateKey(item.inboundFlight, item.outboundFlight, item.date, item.destination) === dupKey
    );
    const prev = exIdx >= 0 ? updatedList[exIdx] : null;

    // 6. Duplicate / update / conflict classification
    const parserErrors = staging.errors || [];
    const hardInvalid =
      legacyStatus === 'INVALID' ||
      parserErrors.length > 0 ||
      (!inbound && !outbound);

    if (options.mode === 'confirmed' && hardInvalid) {
      for (const e of parserErrors) reasons.push(e);
      for (const issue of issues) if (!reasons.includes(issue)) reasons.push(issue);
      items.push({ staging, outcome: 'INVALID', reasons, changedFields: [] });
      continue;
    }

    if (prev) {
      const nextValues = buildUpdatedFields(prev, input, paxCount, rushPax, specialAssistance);
      const changedFields = CHANGED_FIELDS.filter((field) => (prev as any)[field] !== (nextValues as any)[field]);

      if (options.mode === 'always') {
        duplicatesPrevented++;
        report.duplicateConnections.push({
          recordId,
          key: dupKey,
          details: `Duplicate detected for key [${dupKey}]. Duplicate prevented; existing record ${prev.id} updated with latest pax.`,
        });
        duplicateKeys.push({
          key: dupKey,
          existingRecordId: prev.id,
          inbound,
          outbound,
          date,
          destination,
        });
        updatedList[exIdx] = nextValues;
        recordsUpdated++;
        items.push({
          staging,
          outcome: 'UPDATE',
          reasons: ['Existing record updated.'],
          existingRecordId: prev.id,
          changedFields,
        });
        continue;
      }

      // Confirmed (Excel preview) mode
      const conflictReasons: string[] = [];

      if ((prev.lifecycleStatus === 'COMPLETED' || prev.lifecycleStatus === 'ARCHIVED') && changedFields.length > 0) {
        conflictReasons.push(`Existing record is ${prev.lifecycleStatus}.`);
      }

      if (changedFields.includes('inboundBayGate') && gatePart(inboundGate)) {
        const liveGate = liveGateForLeg(options.liveFlights, inbound, date);
        if (liveGate && gatePart(liveGate) !== gatePart(inboundGate)) {
          conflictReasons.push(`Live gate for ${inbound} is ${liveGate}; the file has ${inboundGate}.`);
        }
      }
      if (changedFields.includes('outboundBayGate') && gatePart(outboundGate)) {
        const liveGate = liveGateForLeg(options.liveFlights, outbound, date);
        if (liveGate && gatePart(liveGate) !== gatePart(outboundGate)) {
          conflictReasons.push(`Live gate for ${outbound} is ${liveGate}; the file has ${outboundGate}.`);
        }
      }

      const batchFirst = batchSeen.get(dupKey);
      if (batchFirst && changedFields.length > 0) {
        conflictReasons.push(`Same connection appears twice in this file with different values (rows ${batchFirst.rowNumber} and ${staging.rowNumber}).`);
      }

      if (conflictReasons.length > 0) {
        items.push({
          staging,
          outcome: 'CONFLICT',
          reasons: conflictReasons,
          existingRecordId: prev.id,
          changedFields,
        });
        continue;
      }

      if (changedFields.length === 0) {
        items.push({
          staging,
          outcome: 'DUPLICATE',
          reasons: ['Already exists with the same values.'],
          existingRecordId: prev.id,
          changedFields,
        });
        continue;
      }

      // UPDATE: applied only when the operator confirmed updates.
      if (options.includeUpdates) {
        updatedList[exIdx] = nextValues;
        recordsUpdated++;
      }
      items.push({
        staging,
        outcome: 'UPDATE',
        reasons: options.includeUpdates ? ['Existing record will be updated.'] : ['Existing record differs. Tick "Update existing records" to apply.'],
        existingRecordId: prev.id,
        changedFields,
      });
      continue;
    }

    // No match: create a new record (same shape as the paste import).
    if (options.mode === 'confirmed') {
      const batchFirst = batchSeen.get(dupKey);
      if (batchFirst) {
        // Same key twice in the file; identical rows are duplicates, different rows conflict.
        const nextValues = buildUpdatedFields(batchFirst.record, input, paxCount, rushPax, specialAssistance);
        const changedFields = CHANGED_FIELDS.filter((field) => (batchFirst.record as any)[field] !== (nextValues as any)[field]);
        items.push({
          staging,
          outcome: changedFields.length === 0 ? 'DUPLICATE' : 'CONFLICT',
          reasons:
            changedFields.length === 0
              ? [`Repeated row in this file (row ${batchFirst.rowNumber}).`]
              : [`Same connection appears twice in this file with different values (rows ${batchFirst.rowNumber} and ${staging.rowNumber}).`],
          existingRecordId: batchFirst.record.id,
          changedFields,
        });
        continue;
      }
    }

    const isItt =
      isEchoGateOrStand(outboundGate, input.outboundStand) ||
      (isAlphaGate(inboundGate) && !isAlphaGate(outboundGate)) ||
      (!isAlphaGate(inboundGate) && isAlphaGate(outboundGate)) ||
      outboundGate.startsWith('F') ||
      inboundGate.startsWith('F');

    const isEscort =
      (connectionMinutes !== undefined && connectionMinutes <= 75) ||
      rushPax > 0 ||
      (input.remarks && input.remarks.toUpperCase().includes('HEAVY')) ||
      ['VIP', 'CIP', 'WCHR', 'WCHS', 'WCHC', 'UM'].includes(specialAssistance.toUpperCase());

    const newRecord: ActionPlanRecord = {
      id: recordId,
      inboundFlight: inbound,
      date,
      sta: input.sta || '',
      etaAta: input.etaAta || '',
      inboundBayGate: input.inboundBayGate || (input.inboundStand && inboundGate ? `${input.inboundStand}/${inboundGate}` : inboundGate || ''),
      inboundStand: input.inboundStand,
      inboundGate,
      inboundEta: input.inboundEta,
      origin: input.origin || 'DXB',
      outboundFlight: outbound,
      std: input.std || '',
      etdCtd: input.etdCtd || '',
      outboundBayGate: input.outboundBayGate || (input.outboundStand && outboundGate ? `${input.outboundStand}/${outboundGate}` : outboundGate || ''),
      outboundStand: input.outboundStand,
      outboundGate,
      outboundEtd: input.outboundEtd,
      destination: destination || 'DXB',
      destinationName: input.destinationName || destination,
      classF: input.classF || 0,
      classJ: input.classJ || 0,
      classW: input.classW || 0,
      classY: input.classY || 0,
      paxCount,
      bags: input.bags || 0,
      connTime:
        input.connTime ||
        (connectionMinutes
          ? `${String(Math.floor(connectionMinutes / 60)).padStart(2, '0')}:${String(connectionMinutes % 60).padStart(2, '0')}`
          : ''),
      connectionMinutes,
      statusText: input.statusText || 'CONNECT',
      remarks: input.remarks || '',
      rushPax,
      specialAssistance,
      isIttEligible: isItt,
      isEscortEligible: isEscort,
      status: legacyStatus,
      validationIssues: issues,
      source: 'ACTION_PLAN',
      duplicatePreventedCount: 0,
      createdAtGst: getGstTimestamp(),
      updatedAtGst: getGstTimestamp(),
    };

    updatedList.push(newRecord);
    newCreated++;
    batchSeen.set(dupKey, { record: newRecord, rowNumber: staging.rowNumber });

    const itemReasons = [...parserErrors, ...(staging.warnings || [])];
    for (const issue of issues) if (!itemReasons.includes(issue)) itemReasons.push(issue);
    items.push({
      staging,
      outcome: 'NEW',
      reasons: itemReasons,
      changedFields: [],
    });
  }

  // Recommendations (same messages as the paste import)
  if (report.invalidConnectionTimes.length > 0) {
    report.recommendations.push(
      `Dispatch priority ramp & gate escorts for ${report.invalidConnectionTimes.length} flights with connection windows under MCT (<60m).`
    );
  }
  if (report.invalidGates.length > 0) {
    report.recommendations.push(
      `Synchronize ${report.invalidGates.length} unassigned or anomalous gate records with live AODB AOCC feed.`
    );
  }
  if (duplicatesPrevented > 0) {
    report.recommendations.push(
      `ECC automatically suppressed ${duplicatesPrevented} duplicate passenger records to maintain single source of truth.`
    );
  }

  const counts: ActionPlanImportCounts = {
    total: items.length,
    new: items.filter((i) => i.outcome === 'NEW').length,
    updates: items.filter((i) => i.outcome === 'UPDATE').length,
    duplicates: items.filter((i) => i.outcome === 'DUPLICATE').length,
    conflicts: items.filter((i) => i.outcome === 'CONFLICT').length,
    invalid: items.filter((i) => i.outcome === 'INVALID').length,
  };

  return {
    items,
    counts,
    nextPlans: updatedList,
    validationReport: report,
    duplicateKeys,
  };
}

function gatePieces(bayGate: string | undefined, fallbackStand?: string, fallbackGate?: string): { stand?: string; gate: string } {
  const clean = String(bayGate || '').trim();
  if (!clean) return { stand: fallbackStand, gate: fallbackGate || '' };
  if (clean.includes('/')) {
    const [stand, gate] = clean.split('/');
    return { stand: (stand || '').trim() || fallbackStand, gate: (gate || '').trim() || fallbackGate || '' };
  }
  return { stand: fallbackStand, gate: clean };
}

function buildUpdatedFields(
  prev: ActionPlanRecord,
  input: Partial<ActionPlanRecord>,
  paxCount: number,
  rushPax: number,
  specialAssistance: string
): ActionPlanRecord {
  const inboundBayGate = input.inboundBayGate || prev.inboundBayGate;
  const outboundBayGate = input.outboundBayGate || prev.outboundBayGate;
  const inboundPieces = gatePieces(inboundBayGate, prev.inboundStand, prev.inboundGate);
  const outboundPieces = gatePieces(outboundBayGate, prev.outboundStand, prev.outboundGate);
  return {
    ...prev,
    sta: input.sta || prev.sta,
    etaAta: input.etaAta || prev.etaAta,
    inboundBayGate,
    inboundStand: input.inboundStand !== undefined && input.inboundStand !== '' ? input.inboundStand : inboundPieces.stand,
    inboundGate: input.inboundGate !== undefined && input.inboundGate !== '' ? input.inboundGate : inboundPieces.gate,
    std: input.std || prev.std,
    etdCtd: input.etdCtd || prev.etdCtd,
    outboundBayGate,
    outboundStand: input.outboundStand !== undefined && input.outboundStand !== '' ? input.outboundStand : outboundPieces.stand,
    outboundGate: input.outboundGate !== undefined && input.outboundGate !== '' ? input.outboundGate : outboundPieces.gate,
    classF: input.classF !== undefined ? input.classF : prev.classF,
    classJ: input.classJ !== undefined ? input.classJ : prev.classJ,
    classW: input.classW !== undefined ? input.classW : prev.classW,
    classY: input.classY !== undefined ? input.classY : prev.classY,
    paxCount: Math.max(prev.paxCount, paxCount),
    bags: input.bags !== undefined ? input.bags : prev.bags,
    connTime: input.connTime || prev.connTime,
    statusText: input.statusText || prev.statusText,
    remarks: input.remarks || prev.remarks,
    rushPax: Math.max(prev.rushPax, rushPax),
    specialAssistance: specialAssistance !== 'NONE' ? specialAssistance : prev.specialAssistance,
    duplicatePreventedCount: (prev.duplicatePreventedCount || 0) + 1,
    updatedAtGst: getGstTimestamp(),
  };
}

/** Fingerprint of a plan and the base server version, for the pre-commit recheck. */
export function computeImportFingerprint(plan: ActionPlanImportPlan, baseVersion: string): string {
  const lines = plan.items.map((item) => {
    const r = item.staging.record;
    return [
      `${r.inboundFlight || ''}|${r.outboundFlight || ''}|${r.date || ''}|${r.destination || ''}`,
      item.outcome,
      item.changedFields.join(','),
      item.reasons.join(';'),
      item.existingRecordId || '',
    ].join('#');
  });
  return [baseVersion, `counts:${plan.counts.total}/${plan.counts.new}/${plan.counts.updates}/${plan.counts.duplicates}/${plan.counts.conflicts}/${plan.counts.invalid}`, ...lines].join('\n');
}
