/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus Movement History window. Completed trips stay searchable here
 * without making the live board longer.
 */
import React, { useState, useMemo, useCallback } from 'react';
import { Search, History } from 'lucide-react';
import { useIttBusTrips, IttBusTripStore } from '../../utils/ittBusTripStore';
import {
  filterTrips,
  gstHmFromIso,
  journeyDurationMinutes,
  formatDuration,
  routeLabel,
  tripCabinBreakdown,
  cabinLabel,
  IttTripFilter,
} from '../../utils/ittBusTrips';
import type { IttBusTrip } from '../../utils/ittBusTrips';
import type { IttBusPage } from '../../utils/ittBusPageStore';
import { IttBusStatusChip } from './IttBusStatusChip';
import { useActiveUserId } from '../../utils/userPreferencesStore';
import { buildIttShiftHandover, copyIttBusTeamsText } from '../../utils/ittBusTeamsMessage';
import { exportIttBusHistoryExcel } from '../../services/ittBusHistoryExport';

const BOARD_FILTERS: { id: IttTripFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'intransit', label: 'In Transit' },
  { id: 'arrived', label: 'Arrived' },
  { id: 'alpha', label: 'Alpha' },
  { id: 'charlie', label: 'Charlie' },
];

export default function IttBusMovementHistoryPanel({ onOpenPage }: { onOpenPage?: (page: IttBusPage) => void } = {}) {
  const trips = useIttBusTrips();
  const operatorId = (useActiveUserId() || '').trim();
  const [copiedHandover, setCopiedHandover] = useState(false);
  const [handoverFallback, setHandoverFallback] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<IttTripFilter>('all');
  const [shiftFilter, setShiftFilter] = useState<'current' | 'morning' | 'night' | 'all'>('all');
  const [historyLimit, setHistoryLimit] = useState(50);
  const [selectedTripId, setSelectedTripId] = useState('');
  const [clearing, setClearing] = useState(false);

  const gstHour = (d: Date) => (d.getUTCHours() + 4) % 24;
  const currentShift: 'morning' | 'night' = useMemo(() => {
    const h = gstHour(new Date());
    return h >= 5 && h < 17 ? 'morning' : 'night';
  }, []);

  const effectiveShift = shiftFilter === 'current' ? currentShift : shiftFilter;

  const inShift = useCallback((t: IttBusTrip) => {
    if (effectiveShift === 'all') return true;
    const h = gstHour(new Date(t.releaseTimestamp));
    const morning = h >= 5 && h < 17;
    return effectiveShift === 'morning' ? morning : !morning;
  }, [effectiveShift]);

  const filtered = useMemo(() => filterTrips(trips, filter, search), [trips, filter, search]);
  const historyTrips = useMemo(
    () => filtered.filter((t) => t.status === 'Arrived' || t.status === 'Cancelled').filter(inShift),
    [filtered, inShift],
  );

  const resetSearch = useCallback(() => {
    setSearch('');
    setFilter('all');
  }, []);

  const handleExportAndClear = useCallback(async () => {
    setClearing(true);
    try {
      await exportIttBusHistoryExcel(historyTrips);
      await IttBusTripStore.clearCompletedTrips(operatorId || 'Operator');
    } finally {
      setClearing(false);
    }
  }, [historyTrips, operatorId]);

  const handleCopyHandover = useCallback(async () => {
    const text = buildIttShiftHandover(historyTrips, operatorId || 'Operator', new Date().toISOString());
    const ok = await copyIttBusTeamsText(text);
    if (ok) {
      setCopiedHandover(true);
      setHandoverFallback('');
      window.setTimeout(() => setCopiedHandover(false), 2000);
    } else {
      setCopiedHandover(false);
      setHandoverFallback(text);
    }
  }, [historyTrips, operatorId]);

  return (
    <div
      data-design-id="itt-bus-history"
      data-design-name="ITT Bus Movement History"
      data-design-type="Panel"
      data-design-path="src/components/ittbus/IttBusMovementHistoryPanel.tsx"
      className="itt-ops bg-[var(--theme-bg)] text-[var(--theme-text)] h-full overflow-y-auto p-2 flex flex-col gap-2 text-xs"
    >
      <section className="shrink-0 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
            <History className="w-3.5 h-3.5 text-[var(--theme-text-secondary)]" />
            Movement History (Completed Trips)
          </h3>
          <p className="text-[11px] text-[var(--theme-text-secondary)]">
            Completed trips stay until 05:00 / 17:00 GST, then export to Excel &amp; clear
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenPage?.('operations')}
              className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
            >
              Open Board
            </button>
            <button
              type="button"
              onClick={handleCopyHandover}
              className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
            >
              Copy Shift Handover
            </button>
            <button
              type="button"
              onClick={() => exportIttBusHistoryExcel(historyTrips)}
              className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
            >
              Export to Excel
            </button>
            <button
              type="button"
              onClick={handleExportAndClear}
              disabled={clearing}
              className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap disabled:opacity-50"
            >
              {clearing ? 'Clearing...' : 'Export & Clear Shift'}
            </button>
          </div>
        </div>

        {copiedHandover && (
          <div className="mb-2 text-[11px] font-semibold text-emerald-700">Shift handover copied</div>
        )}
        {handoverFallback && (
          <textarea
            readOnly
            aria-label="Shift handover text"
            rows={8}
            value={handoverFallback}
            className="mb-2 w-full border border-[var(--theme-border)] rounded-md p-2 text-[11px] bg-[var(--theme-bg)] text-[var(--theme-text)] font-mono"
          />
        )}

        <div className="flex flex-wrap items-center gap-2 mb-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search movement history"
              placeholder="Search bus number, Trip ID, flight, destination, gate, or staff..."
              className="w-full border border-[var(--theme-border)] rounded-md pl-8 pr-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500"
            />
          </div>
          <button onClick={resetSearch} className="px-2.5 py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap">
            Reset Search
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {BOARD_FILTERS.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border whitespace-nowrap ${
                    active
                      ? 'bg-blue-700 text-white border-blue-700'
                      : 'border-[var(--theme-border)] hover:bg-[var(--theme-hover)]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
          <select
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value as 'current' | 'morning' | 'night' | 'all')}
            aria-label="Filter by shift"
            className="px-2 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium bg-[var(--theme-bg)] text-[var(--theme-text)]"
            title="Filter by shift"
          >
            <option value="current">Current shift ({currentShift})</option>
            <option value="morning">Morning (05:00-17:00)</option>
            <option value="night">Night (17:00-05:00)</option>
            <option value="all">All shifts</option>
          </select>
          <span className="text-[11px] text-[var(--theme-text-secondary)]">{historyTrips.length} completed trips</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)] border-y border-[var(--theme-border)] bg-[var(--theme-bg)]">
                <th className="px-2 py-1.5 text-left font-semibold">Trip ID</th>
                <th className="px-2 py-1.5 text-left font-semibold">Bus</th>
                <th className="px-2 py-1.5 text-left font-semibold">Route</th>
                <th className="px-2 py-1.5 text-left font-semibold">PAX</th>
                <th className="px-2 py-1.5 text-left font-semibold">Status</th>
                <th className="px-2 py-1.5 text-left font-semibold">Release Time</th>
                <th className="px-2 py-1.5 text-left font-semibold">Arrival Time</th>
                <th className="px-2 py-1.5 text-left font-semibold">Duration</th>
                <th className="px-2 py-1.5 text-left font-semibold">Receiving Staff</th>
                <th className="px-2 py-1.5 text-left font-semibold">Handover</th>
                <th className="px-2 py-1.5 text-left font-semibold">Escorted By</th>
                <th className="px-2 py-1.5 text-left font-semibold">Note</th>
              </tr>
            </thead>
            <tbody>
              {historyTrips.slice(0, historyLimit).map((t) => {
                const cabins = tripCabinBreakdown(t);
                const handoverText =
                  t.handoverStatus === 'Confirmed'
                    ? `Confirmed · ${t.handedOverBy || '-'} · ${gstHmFromIso(t.handedOverAt || '') || '-'}`
                    : t.status === 'Arrived'
                      ? 'Pending'
                      : '—';
                return (
                  <tr
                    key={t.tripId}
                    onClick={() => setSelectedTripId(t.tripId)}
                    className={`border-b border-[var(--theme-border)]/60 cursor-pointer ${
                      selectedTripId === t.tripId ? 'bg-blue-500/10' : 'hover:bg-[var(--theme-hover)]'
                    }`}
                  >
                    <td className="px-2 py-1.5 font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">{t.tripId}</td>
                    <td className="px-2 py-1.5">{t.busNumber}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {routeLabel(t.fromArea)} → {routeLabel(t.toArea)}
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      <div className="font-semibold">{t.passengerCount}</div>
                      {cabins && (
                        <div className="text-[10px] text-[var(--theme-text-secondary)]">{cabinLabel(cabins)}</div>
                      )}
                    </td>
                    <td className="px-2 py-1.5"><IttBusStatusChip status={t.status} /></td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{gstHmFromIso(t.releaseTimestamp)}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{t.arrivalTimestamp ? gstHmFromIso(t.arrivalTimestamp) : '-'}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">
                      {formatDuration(journeyDurationMinutes(t.releaseTimestamp, t.arrivalTimestamp))}
                    </td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{t.receivedBy || t.releasedBy || '-'}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{handoverText}</td>
                    <td className="px-2 py-1.5 whitespace-nowrap">{t.escortedBy || '-'}</td>
                    <td className="px-2 py-1.5 min-w-[160px] max-w-[260px] break-words">{t.arrivalNote || '-'}</td>
                  </tr>
                );
              })}
              {historyTrips.length === 0 && (
                <tr>
                  <td colSpan={12} className="px-2 py-4 text-center text-[var(--theme-text-secondary)]">No completed trips</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {historyTrips.length > historyLimit && (
          <button
            onClick={() => setHistoryLimit((l) => l + 50)}
            className="mt-2 px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] hover:bg-[var(--theme-hover)]"
          >
            Load more
          </button>
        )}
      </section>
    </div>
  );
}
