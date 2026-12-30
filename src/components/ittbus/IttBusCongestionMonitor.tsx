/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Bus Congestion Monitor: warns when two or more In Transit buses were
 * released to the same destination area within the congestion window.
 */
import React, { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { IttBusTrip } from '../../utils/ittBusTrips';
import { computeIttBusCongestion } from '../../utils/ittBusMetrics';

const AREA_NAMES: Record<string, string> = {
  A: 'Alpha',
  C: 'Charlie (Echo)',
  T2: 'Terminal 2',
};

interface IttBusCongestionMonitorProps {
  trips: IttBusTrip[];
  nowMs: number;
  windowMinutes: number;
}

export default function IttBusCongestionMonitor({ trips, nowMs, windowMinutes }: IttBusCongestionMonitorProps) {
  const areas = useMemo(
    () => computeIttBusCongestion(trips, new Date(nowMs).toISOString(), windowMinutes),
    [trips, nowMs, windowMinutes],
  );
  const anyWarning = areas.some((a) => a.warning);

  return (
    <section className="shrink-0 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
          <AlertTriangle className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
          Bus Congestion Monitor
        </h3>
        <div className="flex items-center gap-2">
          {anyWarning && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 whitespace-nowrap">
              Congestion watch
            </span>
          )}
          <span className="text-[11px] text-[var(--theme-text-secondary)]">Window: last {windowMinutes} min</span>
        </div>
      </div>

      {areas.length === 0 ? (
        <div className="text-[11px] text-[var(--theme-text-secondary)]">
          No In Transit buses released in the last {windowMinutes} minutes.
        </div>
      ) : (
        <>
          {areas
            .filter((a) => a.warning)
            .map((a) => {
              const name = AREA_NAMES[a.area] || a.area;
              return (
                <div
                  key={a.area}
                  className="mb-1.5 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1"
                >
                  {name} transfer point: {a.inTransit.length} bus movements expected within {windowMinutes} minutes.
                  Coordinate with the {name} receiving team.
                </div>
              );
            })}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
            {areas.map((a) => (
              <span key={a.area}>
                {AREA_NAMES[a.area] || a.area}: {a.inTransit.length} bus{a.inTransit.length === 1 ? '' : 'es'} (
                {a.inTransit.map((t) => t.busNumber).join(', ')})
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
