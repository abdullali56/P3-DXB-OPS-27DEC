/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * T-Desk Dispatch Board. Stage-based transfer board with a pinned Notebook.text rail.
 * Pending cards come from Action Plan connections and manual transfers.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bus, Search, Clock } from 'lucide-react';
import { useActiveUserId } from '../../utils/userPreferencesStore';
import { useIttBusTrips, arriveTrip, IttBusTripStore } from '../../utils/ittBusTripStore';
import { useGlobalLiveFlights } from '../../utils/liveFlightsStore';
import { ECCOperationsService } from '../../services/eccOperationsService';
import type { ActionPlanRecord } from '../../types/eccOperations';
import type { IttBusTrip } from '../../utils/ittBusTrips';
import { gstHmFromIso, journeyDurationMinutes, formatDuration, routeLabel, tripCabinBreakdown, cabinLabel } from '../../utils/ittBusTrips';
import { tripFlightsLabel } from '../../utils/ittBusFlightLookup';
import {
  ITT_BOARD_COLUMNS,
  buildActionPlanCards,
  buildTripCards,
  mergeBoardColumns,
  filterBoardCards,
  type IttTransferCard,
} from '../../utils/ittTransferBoard';
import { useIttBusSettings } from '../../utils/ittBusSettingsStore';
import { computeIttBusMetrics } from '../../utils/ittBusMetrics';
import { ittBusRushList } from '../../utils/ittBusRush';
import type { IttBusPage } from '../../utils/ittBusPageStore';
import IttBusCongestionMonitor from './IttBusCongestionMonitor';
import IttBusLiveCountdown from './IttBusLiveCountdown';
import IttBusRushMonitor from './IttBusRushMonitor';
import IttDeskTransferCard from './IttDeskTransferCard';
import IttDeskAssignBusDialog from './IttDeskAssignBusDialog';
import IttDeskTransferDialog from './IttDeskTransferDialog';
import IttDeskTripDetailDialog from './IttDeskTripDetailDialog';
import IttDeskNotebookRail from './IttDeskNotebookRail';

const genKey = () => `rk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const inputCls =
  'w-full border border-[var(--theme-border)] rounded-md px-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500';

const COLUMN_COLORS: Record<string, string> = {
  pending: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
  assigned: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  intransit: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  overdue: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  closed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
};

// Arrival defaults. The operator can change them in the Confirm Arrival dialog;
// the last used values are remembered in this browser.
const ARRIVAL_DEFAULTS_KEY = 'itt_bus_arrival_defaults_v1';
const DEFAULT_ARRIVAL_ESCORT = '';
const DEFAULT_ARRIVAL_NOTE = '';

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

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export default function IttBusOperationsScreen({ onOpenPage }: { onOpenPage?: (page: IttBusPage) => void } = {}) {
  const operatorId = (useActiveUserId() || '').trim();
  const trips = useIttBusTrips();
  const liveFlights = useGlobalLiveFlights();
  const { settings } = useIttBusSettings();

  const [query, setQuery] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionPlans, setActionPlans] = useState<ActionPlanRecord[]>(() => {
    try {
      return ECCOperationsService.getActionPlans() || [];
    } catch {
      return [];
    }
  });
  const [detailTripId, setDetailTripId] = useState('');
  const [assignCard, setAssignCard] = useState<IttTransferCard | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [releaseTarget, setReleaseTarget] = useState<IttBusTrip | null>(null);
  const [banner, setBanner] = useState('');
  const bannerTimer = useRef<number | null>(null);
  const [liveToolsOpen, setLiveToolsOpen] = useState(() => readFlag('itt_bus_live_tools_open'));
  const [notebookOpen, setNotebookOpen] = useState(() => readFlag('itt_bus_notebook_open'));

  // Confirm arrival dialog
  const [arriveTarget, setArriveTarget] = useState<IttBusTrip | null>(null);
  const [arriving, setArriving] = useState(false);
  const [arriveEscort, setArriveEscort] = useState(DEFAULT_ARRIVAL_ESCORT);
  const [arriveNote, setArriveNote] = useState(DEFAULT_ARRIVAL_NOTE);
  const [arriveError, setArriveError] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const refresh = () => {
      try {
        setActionPlans(ECCOperationsService.getActionPlans() || []);
      } catch {
        // ignore read errors
      }
    };
    refresh();
    const unsubscribe = ECCOperationsService.subscribe(refresh);
    return unsubscribe;
  }, []);

  useEffect(() => () => {
    if (bannerTimer.current) window.clearTimeout(bannerTimer.current);
  }, []);

  const showBanner = useCallback((message: string) => {
    setBanner(message);
    if (bannerTimer.current) window.clearTimeout(bannerTimer.current);
    bannerTimer.current = window.setTimeout(() => setBanner(''), 4000);
  }, []);

  const todayGst = useMemo(() => new Date(nowMs + 4 * 3600 * 1000).toISOString().slice(0, 10), [nowMs]);
  const gstClock = useMemo(() => new Date(nowMs + 4 * 3600 * 1000).toISOString().slice(11, 19), [nowMs]);

  const actionPlanCards = useMemo(
    () => buildActionPlanCards(actionPlans, liveFlights, trips, nowMs, settings.overdueGraceMinutes),
    [actionPlans, liveFlights, trips, nowMs, settings.overdueGraceMinutes],
  );
  const tripCards = useMemo(
    () => buildTripCards(trips, liveFlights, nowMs, settings.overdueGraceMinutes, todayGst),
    [trips, liveFlights, nowMs, settings.overdueGraceMinutes, todayGst],
  );
  const columns = useMemo(
    () => mergeBoardColumns(filterBoardCards(actionPlanCards, query), filterBoardCards(tripCards, query)),
    [actionPlanCards, tripCards, query],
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

  const summaryItems: { label: string; value: string | number; hint: string }[] = [
    { label: 'Active', value: metrics.activeBuses, hint: 'In transit' },
    { label: 'Released', value: metrics.busesReleasedToday, hint: 'Today (GST)' },
    { label: 'Arrived', value: metrics.busesArrivedToday, hint: 'Today (GST)' },
    { label: 'PAX', value: metrics.totalPassengersToday, hint: 'Today (GST)' },
    { label: 'Rush', value: metrics.rushConnections === null ? '—' : metrics.rushConnections, hint: 'Set rush limits in the rush monitor' },
    { label: 'T2', value: metrics.t2TransfersToday, hint: 'Today (GST)' },
  ];

  const openArriveDialog = useCallback((trip: IttBusTrip) => {
    const defaults = loadArrivalDefaults();
    setArriveTarget(trip);
    setArriveEscort(defaults.escortedBy);
    setArriveNote(defaults.arrivalNote);
    setArriveError('');
  }, []);

  const confirmArrive = useCallback(async () => {
    if (!arriveTarget || arriving) return;
    const isGuestOperator = !operatorId || operatorId === 'guest' || /^guest[-_]/i.test(operatorId);
    if (isGuestOperator) {
      setArriveError('Sign in as an operator to mark arrived. Opening chat so you can join…');
      try { window.dispatchEvent(new CustomEvent('dxb:open-chat')); } catch { /* ignore */ }
      return;
    }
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
        const doneId = arriveTarget.tripId;
        setArriveTarget(null);
        showBanner(`${doneId} is already marked Arrived.`);
        return;
      }
      if (res.conflict) {
        const fresh = IttBusTripStore.getSnapshot().find((t) => t.tripId === arriveTarget.tripId);
        if (fresh) setArriveTarget(fresh);
      }
      setArriveError(res.error || 'Could not mark this trip as arrived. Try again.');
      if (/sign in as an operator|not signed in/i.test(res.error || '')) {
        try { window.dispatchEvent(new CustomEvent('dxb:open-chat')); } catch { /* ignore */ }
      }
      return;
    }
    try {
      localStorage.setItem(ARRIVAL_DEFAULTS_KEY, JSON.stringify({ escortedBy, arrivalNote }));
    } catch {
      // ignore storage errors
    }
    const doneId = arriveTarget.tripId;
    setArriveTarget(null);
    showBanner(`${doneId} marked Arrived${escortedBy ? ` · Escorted by ${escortedBy}` : ''}.`);
  }, [operatorId, arriveTarget, arriveEscort, arriveNote, arriving, showBanner]);

  const handleOpen = useCallback((card: IttTransferCard) => {
    if (card.tripId) setDetailTripId(card.tripId);
    else setAssignCard(card);
  }, []);

  const handleAssign = useCallback((card: IttTransferCard) => {
    setAssignCard(card);
  }, []);

  const handleNext = useCallback(
    (card: IttTransferCard) => {
      if (card.stage === 'pending') {
        setAssignCard(card);
        return;
      }
      if (!card.tripId) return;
      const trip = trips.find((t) => t.tripId === card.tripId);
      if (!trip) return;
      if (card.stage === 'assigned') {
        setReleaseTarget(trip);
        return;
      }
      if (card.stage === 'closed') {
        setDetailTripId(card.tripId);
        return;
      }
      if (trip.status === 'Assigned') {
        setReleaseTarget(trip);
        return;
      }
      if (trip.status === 'In Transit') {
        openArriveDialog(trip);
        return;
      }
      setDetailTripId(card.tripId);
    },
    [trips, openArriveDialog],
  );

  const detailTrip = useMemo(
    () => (detailTripId ? trips.find((t) => t.tripId === detailTripId) || null : null),
    [trips, detailTripId],
  );

  const toggleLiveTools = () => {
    setLiveToolsOpen((prev) => {
      writeFlag('itt_bus_live_tools_open', !prev);
      return !prev;
    });
  };

  const toggleNotebook = () => {
    setNotebookOpen((prev) => {
      writeFlag('itt_bus_notebook_open', !prev);
      return !prev;
    });
  };

  const arriveCabins = arriveTarget ? tripCabinBreakdown(arriveTarget) : null;

  return (
    <div
      data-design-id="itt-bus"
      data-design-name="ITT Bus"
      data-design-type="Panel"
      data-design-path="src/components/ittbus/IttBusOperationsScreen.tsx"
      className="itt-ops bg-[var(--theme-bg)] text-[var(--theme-text)] h-full flex flex-col gap-2 p-2 text-xs overflow-y-auto xl:overflow-hidden"
    >
      {/* ============ HEADER ============ */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-md bg-violet-600 text-white flex items-center justify-center shrink-0">
            <Bus className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="text-sm font-bold tracking-wide">T-Desk Dispatch Board</h1>
              <span className="text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300 whitespace-nowrap">
                ITT BUS FLOW
              </span>
            </div>
            <p className="text-[10px] text-[var(--theme-text-secondary)]">Stage-based transfer board + Pinned Notebook.text sticky rail</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[160px] flex-1 sm:flex-none">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Filter city, flight, bus"
              placeholder="Filter city, flight, bus..."
              className="w-full sm:w-[200px] border border-[var(--theme-border)] rounded-md pl-7 pr-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500"
            />
          </div>
          <span
            className="px-2 py-1 rounded-md border border-[var(--theme-border)] bg-[var(--theme-card)] text-[11px] font-semibold tabular-nums whitespace-nowrap"
            title="GST clock"
          >
            {gstClock} GST
          </span>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="px-2.5 py-1.5 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold whitespace-nowrap"
          >
            + Add Transfer
          </button>
          <button
            type="button"
            onClick={() => onOpenPage?.('history')}
            className="px-2.5 py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)] whitespace-nowrap"
          >
            Open History
          </button>
        </div>
      </header>

      {banner && (
        <div className="shrink-0 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-2 py-1">
          {banner}
        </div>
      )}

      {/* ============ SUMMARY + LIVE TOOLS ============ */}
      <section aria-label="Board summary" className="shrink-0 flex flex-wrap items-center gap-x-3 gap-y-1 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] px-2.5 py-1.5 text-[11px]">
        {summaryItems.map((item, i) => (
          <span key={item.label} title={item.hint} className="whitespace-nowrap">
            {i > 0 && <span className="text-[var(--theme-text-secondary)] mr-3">·</span>}
            <span className="text-[var(--theme-text-secondary)]">{item.label} </span>
            <span className="font-bold tabular-nums">{item.value}</span>
          </span>
        ))}
        <button
          type="button"
          aria-expanded={liveToolsOpen}
          onClick={toggleLiveTools}
          className="ml-auto px-2 py-0.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)] whitespace-nowrap"
        >
          Live tools
        </button>
      </section>

      {liveToolsOpen && (
        <section aria-label="Live tools" className="shrink-0 flex flex-col gap-2 xl:max-h-[45vh] overflow-y-auto">
          <IttBusLiveCountdown />
          <IttBusRushMonitor
            trips={trips}
            thresholds={settings}
            liveFlights={liveFlights}
            nowMs={nowMs}
            operatorId={operatorId}
          />
          <IttBusCongestionMonitor trips={trips} nowMs={nowMs} windowMinutes={settings.congestionWindowMinutes} />
        </section>
      )}

      {/* ============ BOARD + NOTEBOOK RAIL ============ */}
      <div className="grid grid-cols-1 gap-2 xl:grid-cols-[minmax(0,1fr)_280px] min-h-0 flex-1">
        <div className="min-w-0 min-h-0 flex flex-col gap-2">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-2 min-h-0">
            {ITT_BOARD_COLUMNS.map((col) => {
              const list = columns[col.id];
              return (
                <section
                  key={col.id}
                  aria-label={col.label}
                  className="flex flex-col min-h-0 border border-[var(--theme-border)] rounded-lg bg-[var(--theme-card)] p-1.5"
                >
                  <div className="shrink-0 flex items-center justify-between gap-2 px-1 pb-1.5">
                    <h2 className="text-[11px] font-bold uppercase tracking-wide truncate">{col.label}</h2>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border whitespace-nowrap ${COLUMN_COLORS[col.id] || ''}`}>
                      {list.length}
                    </span>
                  </div>
                  <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2">
                    {list.map((card) => (
                      <IttDeskTransferCard
                        key={card.key}
                        card={card}
                        onOpen={handleOpen}
                        onNext={handleNext}
                        onAssign={handleAssign}
                      />
                    ))}
                    {list.length === 0 && (
                      <div className="px-1 py-3 text-center text-[11px] text-[var(--theme-text-secondary)]">No transfers</div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          <div className="xl:hidden shrink-0">
            <button
              type="button"
              aria-expanded={notebookOpen}
              onClick={toggleNotebook}
              className="w-full px-2.5 py-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-[11px] font-semibold hover:bg-[var(--theme-hover)] text-left"
            >
              Notebook.text
            </button>
            {notebookOpen && (
              <div className="mt-1.5 h-[320px]">
                <IttDeskNotebookRail />
              </div>
            )}
          </div>
        </div>

        <div className="hidden xl:flex min-h-0">
          <IttDeskNotebookRail />
        </div>
      </div>

      {/* ============ DIALOGS ============ */}
      {assignCard && (
        <IttDeskAssignBusDialog
          card={assignCard}
          onClose={() => setAssignCard(null)}
          onDone={(message) => {
            setAssignCard(null);
            showBanner(message);
          }}
        />
      )}

      {addOpen && (
        <IttDeskTransferDialog
          mode="add"
          onClose={() => setAddOpen(false)}
          onDone={(message) => showBanner(message)}
        />
      )}

      {releaseTarget && (
        <IttDeskTransferDialog
          mode="release"
          initial={releaseTarget}
          onClose={() => setReleaseTarget(null)}
          onDone={(message) => {
            setReleaseTarget(null);
            showBanner(message);
          }}
        />
      )}

      {detailTrip && (
        <IttDeskTripDetailDialog
          trip={detailTrip}
          onClose={() => setDetailTripId('')}
          onArrive={(trip) => {
            setDetailTripId('');
            openArriveDialog(trip);
          }}
          onRefresh={() => { void IttBusTripStore.refreshFromServer(); }}
        />
      )}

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
                  placeholder="Escorted by (optional)"
                  className={inputCls}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Note</span>
                <input
                  value={arriveNote}
                  onChange={(e) => setArriveNote(e.target.value)}
                  maxLength={300}
                  placeholder="Note (optional)"
                  className={inputCls}
                />
              </label>
            </div>
            {arriveError && (
              <div className="mt-2 text-[11px] font-medium text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md px-2 py-1">
                {arriveError}
              </div>
            )}
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={confirmArrive}
                disabled={arriving}
                className="px-3 py-1.5 rounded-md bg-teal-700 hover:bg-teal-800 text-white font-semibold disabled:opacity-50"
              >
                {arriving ? 'Saving…' : 'Confirm Arrival'}
              </button>
              <button
                type="button"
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
