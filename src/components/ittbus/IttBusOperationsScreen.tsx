/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * ITT Bus Operations — Live Board window. Shows the live movement board, the
 * selected trip, and the Confirm Arrival dialog. Dispatch and Movement History
 * live in their own windows and share the same trip store.
 */
import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { Bus, Search, Clock } from 'lucide-react';
import { useActiveUserId } from '../../utils/userPreferencesStore';
import { useIttBusTrips, arriveTrip, confirmHandover, addTripException, IttBusTripStore } from '../../utils/ittBusTripStore';
import { useGlobalLiveFlights } from '../../utils/liveFlightsStore';
import {
  findIttBusFlight,
  tripFlightsLabel,
} from '../../utils/ittBusFlightLookup';
import { IttFlightDetailCard } from './IttFlightDetailCard';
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
import { buildIttBusTeamsUpdate, buildIttT2Update, copyIttBusTeamsText } from '../../utils/ittBusTeamsMessage';
import { ITT_BUS_DISPATCH_TOOL_ID, ITT_BUS_HISTORY_TOOL_ID } from '../floating/ToolRegistry';
import { useIttBusSettings } from '../../utils/ittBusSettingsStore';
import { computeIttBusMetrics } from '../../utils/ittBusMetrics';
import { ittBusRushList } from '../../utils/ittBusRush';
import IttBusRushMonitor from './IttBusRushMonitor';
import IttBusCongestionMonitor from './IttBusCongestionMonitor';
import { IttBusStatusChip } from './IttBusStatusChip';

const genKey = () => `rk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const BOARD_FILTERS: { id: IttTripFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'intransit', label: 'In Transit' },
  { id: 'arrived', label: 'Arrived' },
  { id: 'alpha-to-charlie', label: 'Alpha -> Charlie' },
  { id: 'charlie-to-alpha', label: 'Charlie -> Alpha' },
  { id: 't2', label: 'Terminal 2' },
];

const inputCls =
  'w-full border border-[var(--theme-border)] rounded-md px-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500';

const EXCEPTION_OPTIONS = [
  { code: 'BUS_DELAYED', label: 'Bus Delayed' },
  { code: 'BUS_CHANGED', label: 'Bus Changed' },
  { code: 'PAX_NOT_LOCATED', label: 'Passenger Not Located' },
  { code: 'PARTIAL_TRANSFER', label: 'Partial Transfer' },
  { code: 'MISSED_CONNECTION', label: 'Missed Connection' },
  { code: 'CANCELLED', label: 'Movement Cancelled (supervisor)' },
];

function exceptionLabel(code: string): string {
  return (EXCEPTION_OPTIONS.find((o) => o.code === code)?.label || code).replace(' (supervisor)', '');
}

// Arrival defaults. The operator can change them in the Confirm Arrival dialog;
// the last used values are remembered in this browser.
const ARRIVAL_DEFAULTS_KEY = 'itt_bus_arrival_defaults_v1';
const DEFAULT_ARRIVAL_ESCORT = 'KHAN';
const DEFAULT_ARRIVAL_NOTE = 'PAX RUSH TO GATE BY KHAN';

function loadArrivalDefaults(): { escortedBy: string; arrivalNote: string } {
  try {
    const raw = localStorage.getItem(ARRIVAL_DEFAULTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        escortedBy: typeof parsed?.escortedBy === 'string' ? parsed.escortedBy : DEFAULT_ARRIVAL_ESCORT,
        arrivalNote: typeof parsed?.arrivalNote === 'string' ? parsed.arrivalNote : DEFAULT_ARRIVAL_NOTE,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { escortedBy: DEFAULT_ARRIVAL_ESCORT, arrivalNote: DEFAULT_ARRIVAL_NOTE };
}

export default function IttBusOperationsScreen({ onOpenTool }: { onOpenTool?: (toolId: string) => void } = {}) {
  const operatorId = (useActiveUserId() || '').trim();
  const trips = useIttBusTrips();
  const liveFlights = useGlobalLiveFlights();
  const { settings } = useIttBusSettings();

  // Search & selection
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<IttTripFilter>('all');
  const [shiftFilter, setShiftFilter] = useState<'current' | 'morning' | 'night' | 'all'>('current');
  const [searchAll, setSearchAll] = useState(true);
  const [selectedTripId, setSelectedTripId] = useState<string>('');

  // Arrival dialog
  const [arriveTarget, setArriveTarget] = useState<IttBusTrip | null>(null);
  const [arriving, setArriving] = useState(false);
  const [arriveEscort, setArriveEscort] = useState(DEFAULT_ARRIVAL_ESCORT);
  const [arriveNote, setArriveNote] = useState(DEFAULT_ARRIVAL_NOTE);
  const [arriveError, setArriveError] = useState('');
  const [arriveMsg, setArriveMsg] = useState('');

  // Copy Teams update feedback for the selected trip
  const [copiedTripId, setCopiedTripId] = useState('');
  const [copyFailedTripId, setCopyFailedTripId] = useState('');
  const [copyFailedText, setCopyFailedText] = useState('');

  // Handover, exceptions and live countdown clock
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [detailMsg, setDetailMsg] = useState('');
  const [detailError, setDetailError] = useState('');
  const [exceptionCode, setExceptionCode] = useState('BUS_DELAYED');
  const [exceptionNote, setExceptionNote] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setDetailMsg('');
    setDetailError('');
    setExceptionNote('');
    setCopyFailedText('');
  }, [selectedTripId]);

  const gstHour = (d: Date) => (d.getUTCHours() + 4) % 24;
  const currentShift: 'morning' | 'night' = useMemo(() => {
    const h = gstHour(new Date());
    return h >= 5 && h < 17 ? 'morning' : 'night';
  }, []);

  const effectiveShift = shiftFilter === 'current' ? currentShift : shiftFilter;

  const filtered = useMemo(() => filterTrips(trips, filter, search), [trips, filter, search]);

  const inShift = useCallback((t: IttBusTrip) => {
    if (effectiveShift === 'all') return true;
    const h = gstHour(new Date(t.releaseTimestamp));
    const morning = h >= 5 && h < 17;
    return effectiveShift === 'morning' ? morning : !morning;
  }, [effectiveShift]);

  const boardTrips = useMemo(
    () => {
      const base = filter === 'all' && !searchAll ? filtered.filter((t) => t.status === 'In Transit') : filtered;
      return base.filter(inShift);
    },
    [filtered, filter, searchAll, inShift],
  );
  const historyTrips = useMemo(() => filtered.filter((t) => t.status === 'Arrived').filter(inShift), [filtered, inShift]);

  const selectedTrip = useMemo(
    () =>
      trips.find((t) => t.tripId === selectedTripId) ||
      boardTrips[0] ||
      historyTrips[0] ||
      null,
    [trips, selectedTripId, boardTrips, historyTrips],
  );

  const selectedCabins = selectedTrip ? tripCabinBreakdown(selectedTrip) : null;
  const arriveCabins = arriveTarget ? tripCabinBreakdown(arriveTarget) : null;

  const selectedInboundLookup = useMemo(
    () => findIttBusFlight(liveFlights, selectedTrip?.inboundFlight || '', 'A'),
    [liveFlights, selectedTrip?.inboundFlight],
  );
  const selectedOutboundLookup = useMemo(
    () => findIttBusFlight(liveFlights, selectedTrip?.outboundFlight || '', 'D'),
    [liveFlights, selectedTrip?.outboundFlight],
  );

  const rushList = useMemo(
    () => ittBusRushList(trips, liveFlights, settings, nowMs),
    [trips, liveFlights, settings, nowMs],
  );
  const rushLimitsSet = settings.rushWarningMinutes !== null && settings.rushCriticalMinutes !== null;
  const rushCount = rushLimitsSet
    ? rushList.filter((r) => r.level === 'Rush' || r.level === 'Critical').length
    : null;
  const nowIso = useMemo(() => new Date(nowMs).toISOString(), [nowMs]);
  const metrics = useMemo(
    () => computeIttBusMetrics(trips, nowIso, settings, rushCount),
    [trips, nowIso, settings, rushCount],
  );
  const metricCards: { label: string; value: number | null; note: string; hint?: string }[] = [
    { label: 'Active Buses', value: metrics.activeBuses, note: 'In transit' },
    { label: 'Buses Released', value: metrics.busesReleasedToday, note: 'Today (GST)' },
    { label: 'Buses Arrived', value: metrics.busesArrivedToday, note: 'Today (GST)' },
    { label: 'Total Passengers', value: metrics.totalPassengersToday, note: 'Today (GST)' },
    { label: 'Completed Transfers', value: metrics.completedTransfersToday, note: 'Handover confirmed' },
    { label: 'Rush Connections', value: metrics.rushConnections, note: 'Rush or critical', hint: 'Set rush limits in the rush monitor' },
    { label: 'Delayed Transfers', value: metrics.delayedTransfers, note: 'Awaiting limit', hint: 'No maximum transfer duration is set yet' },
    { label: 'T2 Transfers', value: metrics.t2TransfersToday, note: 'Today (GST)' },
    { label: 'Pending Transfers', value: metrics.pendingTransfers, note: 'No data source', hint: 'Needs passenger assignment data' },
  ];

  const openArriveDialog = useCallback((trip: IttBusTrip) => {
    const defaults = loadArrivalDefaults();
    setArriveTarget(trip);
    setArriveEscort(defaults.escortedBy);
    setArriveNote(defaults.arrivalNote);
    setArriveError('');
    setArriveMsg('');
  }, []);

  const confirmArrive = useCallback(async () => {
    if (!arriveTarget || arriving) return;
    setArriving(true);
    setArriveError('');
    const escortedBy = arriveEscort.trim();
    const arrivalNote = arriveNote.trim();
    const res = await arriveTrip(operatorId, arriveTarget.tripId, genKey(), arriveTarget.recordVersion, {
      escortedBy,
      arrivalNote,
    });
    setArriving(false);
    if (!res.ok) {
      if (res.alreadyArrived) {
        await IttBusTripStore.refreshFromServer();
        setArriveTarget(null);
        setArriveMsg(`${arriveTarget.tripId} is already marked Arrived.`);
        return;
      }
      if (res.conflict) {
        // Another operator changed the trip. Use the fresh record for the retry.
        const fresh = IttBusTripStore.getSnapshot().find((t) => t.tripId === arriveTarget.tripId);
        if (fresh) setArriveTarget(fresh);
      }
      setArriveError(res.error || 'Could not mark this trip as arrived. Try again.');
      return;
    }
    try {
      localStorage.setItem(ARRIVAL_DEFAULTS_KEY, JSON.stringify({ escortedBy, arrivalNote }));
    } catch {
      // ignore storage errors
    }
    setArriveTarget(null);
    setArriveMsg(
      `${arriveTarget.tripId} marked Arrived${escortedBy ? ` · Escorted by ${escortedBy}` : ''}.`,
    );
  }, [operatorId, arriveTarget, arriveEscort, arriveNote, arriving]);

  const handleCopySelected = useCallback(async (trip: IttBusTrip, kind: 'default' | 't2' = 'default') => {
    const text = kind === 't2' ? buildIttT2Update(trip) : buildIttBusTeamsUpdate(trip);
    const ok = await copyIttBusTeamsText(text);
    setCopiedTripId(ok ? trip.tripId : '');
    setCopyFailedTripId(ok ? '' : trip.tripId);
    setCopyFailedText(ok ? '' : text);
    if (ok) window.setTimeout(() => setCopiedTripId((cur) => (cur === trip.tripId ? '' : cur)), 2000);
  }, []);

  const handleConfirmHandover = useCallback(async () => {
    if (!selectedTrip || handoverBusy) return;
    setHandoverBusy(true);
    setDetailError('');
    setDetailMsg('');
    const res = await confirmHandover(operatorId, selectedTrip.tripId, selectedTrip.recordVersion);
    setHandoverBusy(false);
    if (!res.ok) {
      setDetailError(res.error || 'Could not confirm the handover.');
      return;
    }
    setDetailMsg('Handover confirmed.');
  }, [operatorId, selectedTrip, handoverBusy]);

  const handleRecordException = useCallback(async () => {
    if (!selectedTrip) return;
    setDetailError('');
    setDetailMsg('');
    const res = await addTripException(operatorId, selectedTrip.tripId, exceptionCode, exceptionNote.trim(), selectedTrip.recordVersion);
    if (!res.ok) {
      setDetailError(res.error || 'Could not record the exception.');
      return;
    }
    setExceptionNote('');
    setDetailMsg('Exception recorded.');
  }, [operatorId, selectedTrip, exceptionCode, exceptionNote]);

  const resetSearch = useCallback(() => {
    setSearch('');
    setFilter('all');
  }, []);

  const selectedRoute = selectedTrip
    ? `${routeLabel(selectedTrip.fromArea)} → ${routeLabel(selectedTrip.toArea)}`
    : '';

  return (
    <div
      data-design-id="itt-bus"
      data-design-name="ITT Bus"
      data-design-type="Panel"
      data-design-path="src/components/ittbus/IttBusOperationsScreen.tsx"
      className="itt-ops bg-[var(--theme-bg)] text-[var(--theme-text)] h-full overflow-y-auto p-2 flex flex-col gap-2 text-xs"
    >
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-bold tracking-wide">
          <Bus className="w-4 h-4 text-blue-600" />
          ITT BUS OPERATIONS — LIVE BOARD
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenTool?.(ITT_BUS_DISPATCH_TOOL_ID)}
            className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
          >
            Open Dispatch
          </button>
          <button
            type="button"
            onClick={() => onOpenTool?.(ITT_BUS_HISTORY_TOOL_ID)}
            className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
          >
            Open History
          </button>
        </div>
      </div>

      {/* ============ DASHBOARD ============ */}
      <section aria-label="ITT bus dashboard" className="shrink-0 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2">
        {metricCards.map((c) => (
          <div
            key={c.label}
            title={c.hint}
            className="border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] px-2.5 py-1.5 min-w-0"
          >
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)] truncate">{c.label}</div>
            <div className="text-base font-bold leading-tight">{c.value === null ? '—' : c.value}</div>
            <div className="text-[10px] text-[var(--theme-text-secondary)] truncate">{c.value === null ? c.hint || c.note : c.note}</div>
          </div>
        ))}
      </section>

      <IttBusRushMonitor
        trips={trips}
        thresholds={settings}
        liveFlights={liveFlights}
        nowMs={nowMs}
        operatorId={operatorId}
      />

      <IttBusCongestionMonitor trips={trips} nowMs={nowMs} windowMinutes={settings.congestionWindowMinutes} />

      {/* ============ SEARCH + LIVE BOARD + SELECTED TRIP ============ */}
      <section className="shrink-0 grid grid-cols-1 xl:grid-cols-[minmax(0,2.1fr)_minmax(280px,1fr)] gap-2">
        {/* Live movement board */}
        <div className="border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-2.5 min-w-0">
          {arriveMsg && (
            <div className="mb-2 text-[11px] font-semibold text-emerald-700 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-2 py-1 animate-in fade-in duration-150">
              {arriveMsg}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search trips"
                placeholder="Search bus number, Trip ID, flight, destination, gate, or staff..."
                className="w-full border border-[var(--theme-border)] rounded-md pl-8 pr-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-medium cursor-pointer whitespace-nowrap">
              <input type="checkbox" checked={searchAll} onChange={(e) => setSearchAll(e.target.checked)} className="accent-blue-600 w-3.5 h-3.5" />
              Search All Movements
            </label>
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
            <span className="text-[11px] text-[var(--theme-text-secondary)]">{boardTrips.length} matching trips</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] border-collapse text-xs">
              <thead>
                <tr className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)] border-y border-[var(--theme-border)] bg-[var(--theme-bg)]">
                  <th className="px-2 py-1.5 text-left font-semibold">Trip ID</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Bus</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Route</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Flights &amp; Gate</th>
                  <th className="px-2 py-1.5 text-left font-semibold">PAX</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Released</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Status</th>
                  <th className="px-2 py-1.5 text-left font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {boardTrips.map((t) => {
                  const isSelected = selectedTrip?.tripId === t.tripId;
                  const cabins = tripCabinBreakdown(t);
                  return (
                    <tr
                      key={t.tripId}
                      onClick={() => setSelectedTripId(t.tripId)}
                      className={`border-b border-[var(--theme-border)]/60 cursor-pointer ${
                        isSelected ? 'bg-blue-500/10' : 'hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      <td className="px-2 py-1.5 font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">{t.tripId}</td>
                      <td className="px-2 py-1.5">{t.busNumber}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        {routeLabel(t.fromArea)} → {routeLabel(t.toArea)}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{tripFlightsLabel(t)}</td>
                      <td className="px-2 py-1.5 whitespace-nowrap">
                        <div className="font-semibold">{t.passengerCount}</div>
                        {cabins && (
                          <div className="text-[10px] text-[var(--theme-text-secondary)]">{cabinLabel(cabins)}</div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap">{gstHmFromIso(t.releaseTimestamp)}</td>
                      <td className="px-2 py-1.5"><IttBusStatusChip status={t.status} /></td>
                      <td className="px-2 py-1.5">
                        {t.status === 'In Transit' ? (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTripId(t.tripId);
                              openArriveDialog(t);
                            }}
                            className="px-2.5 py-1 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold whitespace-nowrap"
                          >
                            Mark Arrived
                          </button>
                        ) : (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedTripId(t.tripId);
                            }}
                            className="px-2.5 py-1 rounded-md border border-[var(--theme-border)] text-[11px] hover:bg-[var(--theme-hover)]"
                          >
                            View
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {boardTrips.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-2 py-4 text-center text-[var(--theme-text-secondary)]">
                      <div>No matching trips</div>
                      <div className="mt-1 text-[11px]">Try “All shifts” or Reset Search.</div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected trip detail panel */}
        <div className="border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-3 min-w-0 flex flex-col">
          {selectedTrip ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-blue-600 dark:text-blue-400">{selectedTrip.tripId}</span>
                <IttBusStatusChip status={selectedTrip.status} />
              </div>
              <div className="mt-1 font-bold text-[13px]">
                Bus {selectedTrip.busNumber} · {selectedRoute}
              </div>
              <div className="h-px bg-[var(--theme-border)] my-2.5" />
              <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Inbound / Outbound</div>
                  <div className="font-semibold">{selectedTrip.inboundFlight || '—'} / {selectedTrip.outboundFlight || '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Dest / Gate</div>
                  <div className="font-semibold">{selectedTrip.destination || '—'} · Gate {selectedTrip.gate || '—'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Released</div>
                  <div className="font-semibold">{gstHmFromIso(selectedTrip.releaseTimestamp)} GST</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Arrival</div>
                  <div className="font-semibold">
                    {selectedTrip.status === 'Arrived' && selectedTrip.arrivalTimestamp
                      ? gstHmFromIso(selectedTrip.arrivalTimestamp)
                      : 'Pending'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Passengers</div>
                  <div className="font-semibold">
                    {selectedTrip.passengerCount} Pax{selectedCabins ? ` · ${cabinLabel(selectedCabins)}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Released By</div>
                  <div className="font-semibold">{selectedTrip.releasedBy || '-'}</div>
                </div>
                {selectedTrip.status === 'Arrived' && (
                  <>
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Received By</div>
                      <div className="font-semibold">{selectedTrip.receivedBy || '-'}</div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Escorted By</div>
                      <div className="font-semibold">{selectedTrip.escortedBy || '-'}</div>
                    </div>
                    <div className="col-span-2">
                      <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Note</div>
                      <div className="font-semibold break-words">{selectedTrip.arrivalNote || '-'}</div>
                    </div>
                  </>
                )}
              </div>
              {selectedTrip.status === 'Arrived' && selectedTrip.handoverStatus === 'Confirmed' && (
                <div className="mt-2 text-[11px] font-semibold text-emerald-700">
                  Handover: Confirmed by {selectedTrip.handedOverBy || '-'} at {gstHmFromIso(selectedTrip.handedOverAt || '') || '-'}
                </div>
              )}
              {selectedTrip.status === 'Arrived' && selectedTrip.handoverStatus !== 'Confirmed' && (
                <button
                  type="button"
                  aria-label="Confirm Handover"
                  onClick={handleConfirmHandover}
                  disabled={handoverBusy}
                  className="mt-3 w-full py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold disabled:opacity-50"
                >
                  {handoverBusy ? 'Saving…' : 'Confirm Handover'}
                </button>
              )}
              {selectedTrip.exceptions && selectedTrip.exceptions.length > 0 && (
                <div className="mt-2.5">
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Exceptions</div>
                  {selectedTrip.exceptions.map((ex, i) => (
                    <div key={`${ex.code}-${i}`} className="text-[11px] font-medium break-words">
                      {exceptionLabel(ex.code)} · {ex.note || '-'} · {ex.operator || '-'} · {gstHmFromIso(ex.at) || '-'}
                    </div>
                  ))}
                </div>
              )}
              {selectedTrip.status !== 'Cancelled' && (
                <div className="mt-2.5 border-t border-[var(--theme-border)] pt-2">
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)] mb-1">Record Exception</div>
                  <div className="flex flex-col gap-1.5">
                    <select
                      aria-label="Exception type"
                      value={exceptionCode}
                      onChange={(e) => setExceptionCode(e.target.value)}
                      className={inputCls}
                    >
                      {EXCEPTION_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>{o.label}</option>
                      ))}
                    </select>
                    <input
                      aria-label="Exception note"
                      value={exceptionNote}
                      maxLength={300}
                      onChange={(e) => setExceptionNote(e.target.value)}
                      placeholder="Short note (optional)"
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={handleRecordException}
                      className="px-2.5 py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
                    >
                      Record Exception
                    </button>
                  </div>
                </div>
              )}
              {detailError && (
                <div className="mt-2 text-[11px] font-medium text-rose-700 bg-rose-500/10 border border-rose-500/30 rounded-md px-2 py-1">
                  {detailError}
                </div>
              )}
              {detailMsg && (
                <div className="mt-2 text-[11px] font-medium text-emerald-700 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-2 py-1">
                  {detailMsg}
                </div>
              )}
              {selectedTrip.status === 'In Transit' && (
                <button
                  onClick={() => openArriveDialog(selectedTrip)}
                  className="mt-3 w-full py-2 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
                >
                  Confirm Arrival for Selected Trip
                </button>
              )}
              <button
                type="button"
                onClick={() => handleCopySelected(selectedTrip)}
                className="mt-2 w-full py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
              >
                Copy Teams Update
              </button>
              <div className="mt-2 flex flex-col gap-1.5">
                {selectedTrip.fromArea === 'A' && (
                  <button
                    type="button"
                    onClick={() => handleCopySelected(selectedTrip)}
                    className="w-full py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
                  >
                    Copy Alpha Update
                  </button>
                )}
                {selectedTrip.fromArea === 'C' && (
                  <button
                    type="button"
                    onClick={() => handleCopySelected(selectedTrip)}
                    className="w-full py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
                  >
                    Copy Echo Update
                  </button>
                )}
                {(selectedTrip.fromArea === 'T2' || selectedTrip.toArea === 'T2') && (
                  <button
                    type="button"
                    onClick={() => handleCopySelected(selectedTrip, 't2')}
                    className="w-full py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
                  >
                    Copy T2 Update
                  </button>
                )}
              </div>
              {copiedTripId === selectedTrip.tripId && (
                <div className="mt-1 text-[11px] font-semibold text-emerald-700">Copied</div>
              )}
              {copyFailedTripId === selectedTrip.tripId && (
                <>
                  <div className="mt-1 text-[11px] font-semibold text-rose-700">Copy failed - select and copy manually</div>
                  <textarea
                    readOnly
                    aria-label="Teams update text"
                    rows={8}
                    value={copyFailedText || buildIttBusTeamsUpdate(selectedTrip)}
                    className="mt-1.5 w-full border border-[var(--theme-border)] rounded-md p-2 text-[11px] bg-[var(--theme-bg)] text-[var(--theme-text)] font-mono"
                  />
                </>
              )}
              {(selectedTrip.inboundFlight || selectedTrip.outboundFlight) && (
                <div className="mt-2.5 grid grid-cols-1 gap-2">
                  {selectedTrip.inboundFlight && (
                    <IttFlightDetailCard
                      kind="inbound"
                      query={selectedTrip.inboundFlight}
                      lookup={selectedInboundLookup}
                      compact
                    />
                  )}
                  {selectedTrip.outboundFlight && (
                    <IttFlightDetailCard
                      kind="outbound"
                      query={selectedTrip.outboundFlight}
                      lookup={selectedOutboundLookup}
                      compact
                    />
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-center text-[11px] text-[var(--theme-text-secondary)] py-6">
              Select a trip to view details.
            </div>
          )}
        </div>
      </section>

      {/* ============ ARRIVAL CONFIRMATION DIALOG ============ */}
      {arriveTarget && (
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center z-[1000] p-4"
          onClick={() => setArriveTarget(null)}
        >
          <div
            className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-4 w-full max-w-[440px] text-xs animate-in fade-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="flex items-center gap-1.5 font-bold text-sm mb-2">
              <Clock className="w-4 h-4 text-teal-600" />
              Confirm Bus Arrival
            </h4>
            <div className="space-y-1">
              <div>Trip ID: {arriveTarget.tripId}</div>
              <div>Bus Number: {arriveTarget.busNumber}</div>
              <div>Flights: {tripFlightsLabel(arriveTarget)}</div>
              <div>
                Passengers: {arriveTarget.passengerCount} Pax{arriveCabins ? ` (${cabinLabel(arriveCabins)})` : ''}
              </div>
              <div>Route: {routeLabel(arriveTarget.fromArea)} → {routeLabel(arriveTarget.toArea)}</div>
              <div>Released: {gstHmFromIso(arriveTarget.releaseTimestamp)}</div>
              <div>Receiving area: {routeLabel(arriveTarget.toArea)}</div>
              <div>Current elapsed: {formatDuration(journeyDurationMinutes(arriveTarget.releaseTimestamp, new Date().toISOString()))}</div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Escorted by</span>
                <input
                  value={arriveEscort}
                  onChange={(e) => setArriveEscort(e.target.value)}
                  maxLength={60}
                  placeholder="e.g. KHAN"
                  className={inputCls}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Note</span>
                <input
                  value={arriveNote}
                  onChange={(e) => setArriveNote(e.target.value)}
                  maxLength={300}
                  placeholder="e.g. PAX RUSH TO GATE BY KHAN"
                  className={inputCls}
                />
              </label>
            </div>
            {arriveError && (
              <div className="mt-2 text-[11px] font-medium text-rose-700 bg-rose-500/10 border border-rose-500/30 rounded-md px-2 py-1">
                {arriveError}
              </div>
            )}
            <div className="mt-3 flex gap-2">
              <button
                onClick={confirmArrive}
                disabled={arriving}
                className="px-3 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white font-semibold disabled:opacity-50"
              >
                {arriving ? 'Saving…' : 'Confirm Arrival'}
              </button>
              <button
                onClick={() => setArriveTarget(null)}
                disabled={arriving}
                className="px-3 py-1.5 rounded-md border border-[var(--theme-border)] hover:bg-[var(--theme-hover)]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
