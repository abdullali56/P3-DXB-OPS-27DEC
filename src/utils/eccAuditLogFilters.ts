/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ECCAuditLog } from '../types/eccOperations';

export const ECC_LOG_SEVERITIES = ['CRITICAL', 'WARNING', 'SUCCESS', 'INFO'] as const;
export type ECCLogSeverity = (typeof ECC_LOG_SEVERITIES)[number];

export interface AuditLogFilterOptions {
  query: string;
  severity: 'ALL' | ECCLogSeverity;
  eventType: string;
}

/** ACTION_PLAN_IMPORT -> ACTION PLAN IMPORT */
export function formatAuditEventLabel(eventType: string): string {
  return String(eventType || '').replace(/_/g, ' ').trim().toUpperCase();
}

/** Filter by text, severity and event type. Return newest first; keep stored order for equal times. */
export function filterAuditLogs(logs: ECCAuditLog[], options: AuditLogFilterOptions): ECCAuditLog[] {
  const query = (options.query || '').trim().toLowerCase();
  const indexed = logs.map((log, index) => ({ log, index }));

  const filtered = indexed.filter(({ log }) => {
    if (options.severity !== 'ALL' && log.severity !== options.severity) return false;
    if (options.eventType !== 'ALL' && log.eventType !== options.eventType) return false;
    if (!query) return true;
    const haystack = [log.details, log.flightNumber, log.recordKey, log.eventType, log.id]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });

  filtered.sort((a, b) => {
    const ta = a.log.timestampGst || '';
    const tb = b.log.timestampGst || '';
    if (ta === tb) return a.index - b.index;
    return ta < tb ? 1 : -1;
  });

  return filtered.map((entry) => entry.log);
}

export function getAuditLogSeverityCounts(logs: ECCAuditLog[]): Record<'ALL' | ECCLogSeverity, number> {
  const counts: Record<'ALL' | ECCLogSeverity, number> = {
    ALL: logs.length,
    CRITICAL: 0,
    WARNING: 0,
    SUCCESS: 0,
    INFO: 0,
  };
  for (const log of logs) {
    if (log.severity === 'CRITICAL' || log.severity === 'WARNING' || log.severity === 'SUCCESS' || log.severity === 'INFO') {
      counts[log.severity] += 1;
    }
  }
  return counts;
}
