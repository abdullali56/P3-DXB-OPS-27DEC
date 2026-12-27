import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellRing,
  Check,
  Download,
  RefreshCw,
  Search,
  X,
  AlertTriangle,
  Copy,
  History,
  PlaneLanding,
  PlaneTakeoff,
} from 'lucide-react';
import { resolveArrivalMapping, resolveDepartureMapping } from '../utils/standGateMapping';
import { useActiveUserId } from '../utils/userPreferencesStore';
import { AirlineFilter, TerminalFilter, ShiftType } from '../types/flight';
import {
  consolidateActiveGateAlerts,
  describeGateMonitorScope,
  describeShiftScope,
  eventMatchesGateMonitorScope,
  isActiveGateChangeAlert,
  parseGateScheduledMs,
  type ConsolidatedGateAlert,
} from '../utils/gateChangeScopeFilter';
import { resolveGateChangeDetails } from '../utils/gateChangeGateDetails';

export interface GateChangeMonitorProps {
  currentUser?: { id?: string; name?: string; email?: string } | null;
  airlineFilter?: AirlineFilter;
  terminalFilter?: TerminalFilter;
  shiftFilter?: ShiftType;
  compactInline?: boolean;
}

interface GateChangeAck {
  ackId: string;
  eventId: string;
  userId: string;
  userName: string;
  acknowledgedAt: string;
}

interface GateChangeEvent {
  eventId: string;
  identityKey: string;
  flightNumber: string;
  operation: 'ARRIVAL' | 'DEPARTURE';
  operationalDate: string;
  origin: string;
  destination: string;
  previousGate: string;
  newGate: string;
  previousStand: string;
  newStand: string;
  terminal: string;
  sourceEventTime: string;
  detectedAt: string;
  scheduledTime?: string;
  sourceSystem: string;
  sourceRecordId: string;
  sourceVersion: string;
  flightStatus?: string;
  flightRemarksCode?: string;
  estimatedDepartureTime?: string;
  actualDepartureTime?: string;
  changeType?: 'GATE' | 'STAND' | 'GATE_AND_STAND';
  statusUpdatedAt?: string;
  suppressedReason?: string;
  verificationRequired?: boolean;
  verificationReason?: string;
  lifecycle?: 'ACTIVE' | 'ACKNOWLEDGED' | 'SUPERSEDED' | 'EXPIRED' | 'ARCHIVED';
  changeSequence: number;
  notificationStatus: 'PENDING' | 'ACKNOWLEDGED';
  acknowledgements: GateChangeAck[];
}

interface GateMonitorSummary {
  totalMonitored: number;
  arrivalsMonitored: number;
  departuresMonitored: number;
  gateChangesDetected: number;
  pendingAcknowledgements: number;
  acknowledgedChanges: number;
  lastFeedAt: string;
  lastSaveAt: string;
  lastExcelExportAt: string;
  monitoringStatus: 'ACTIVE' | 'UNAVAILABLE';
  storageStatus: 'OK' | 'ERROR';
  lastProcessingError: string;
  lifecycleCounts?: {
    ACTIVE: number;
    ACKNOWLEDGED: number;
    SUPERSEDED: number;
    EXPIRED: number;
    ARCHIVED: number;
  };
  serverTime: string;
}

type MonitorFilter = 'ALL' | 'ARRIVALS' | 'DEPARTURES' | 'UNACKNOWLEDGED' | 'ACKNOWLEDGED' | 'NEEDS_VERIFY' | 'TODAY';
type ChangeKindFilter = 'ALL' | EventChangeKind;
type LifecycleFilter = 'ALL' | 'ACTIVE' | 'ACKNOWLEDGED' | 'SUPERSEDED' | 'EXPIRED' | 'ARCHIVED';
const LIFECYCLE_OPTIONS: LifecycleFilter[] = ['ALL', 'ACTIVE', 'ACKNOWLEDGED', 'SUPERSEDED', 'EXPIRED', 'ARCHIVED'];

function dxbDateString(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function formatDxbTime(iso?: string, isFlightSchedule = false): string {
  if (!iso) return '—';
  const ms = isFlightSchedule ? parseGateScheduledMs(iso) : Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms)) + ' GST';
  } catch {
    return iso;
  }
}

function formatDxbClockOnly(iso?: string): string {
  if (!iso) return '—';
  const ms = parseGateScheduledMs(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dubai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ms)) + ' GST';
  } catch {
    return iso;
  }
}

function resolveEventArea(event: GateChangeEvent, gate: string, stand: string): string {
  try {
    if (event.operation === 'ARRIVAL') {
      const mapping = resolveArrivalMapping(stand, gate, event.terminal);
      return mapping.arrivalArea || '—';
    }
    const mapping = resolveDepartureMapping(gate, stand);
    return mapping.departureConcourse || '—';
  } catch {
    return '—';
  }
}

type EventChangeKind = 'GATE' | 'STAND' | 'GATE_AND_STAND';

function getChangeKind(event: GateChangeEvent): EventChangeKind {
  const gateChanged = (event.previousGate || '') !== (event.newGate || '');
  const standChanged = (event.previousStand || '') !== (event.newStand || '');
  if (gateChanged && standChanged) return 'GATE_AND_STAND';
  if (standChanged) return 'STAND';
  return 'GATE';
}

function changeHeadline(kind: EventChangeKind): string {
  if (kind === 'STAND') return 'STAND CHANGED';
  if (kind === 'GATE_AND_STAND') return 'GATE + STAND CHANGED';
  return 'GATE CHANGED';
}

function primaryPreviousLabel(event: GateChangeEvent, kind: EventChangeKind): string {
  const value = kind === 'STAND' ? event.previousStand : event.previousGate;
  return value || 'Unassigned';
}

function primaryNewLabel(event: GateChangeEvent, kind: EventChangeKind): string {
  const value = kind === 'STAND' ? event.newStand : event.newGate;
  return value || 'Unassigned';
}

function isAcknowledgedBy(event: GateChangeEvent, userId: string): boolean {
  return event.acknowledgements.some((a) => a.userId === userId);
}

const EventCard: React.FC<{
  event: GateChangeEvent;
  userId: string;
  compact?: boolean;
  acking: boolean;
  onAcknowledge: (eventId: string) => void;
  consolidation?: ConsolidatedGateAlert<GateChangeEvent>;
  onAcknowledgeMany?: (eventIds: string[]) => void;
}> = ({ event, userId, compact = false, acking, onAcknowledge, consolidation, onAcknowledgeMany }) => {
  const acked = isAcknowledgedBy(event, userId);
  const previousArea = resolveEventArea(event, event.previousGate, event.previousStand);
  const newArea = resolveEventArea(event, event.newGate, event.newStand);
  const changeKind = getChangeKind(event);
  const operationLabel = event.operation === 'ARRIVAL' ? 'ARRIVAL' : 'DEPARTURE';
  const primaryFieldLabel = changeKind === 'STAND' && !consolidation ? 'STAND' : 'GATE';

  if (compact) {
    const originalGate = consolidation ? consolidation.originalGate : primaryPreviousLabel(event, changeKind);
    const latestGate = consolidation ? consolidation.latestGate : primaryNewLabel(event, changeKind);
    const changeCount = consolidation ? consolidation.changeCount : 1;
    const lastUpdatedAt = consolidation ? consolidation.lastDetectedAt : event.detectedAt;
    const headline = consolidation ? 'GATE CHANGED' : changeHeadline(changeKind);
    const originalArea = consolidation
      ? resolveEventArea(consolidation.events[0], consolidation.events[0].previousGate, consolidation.events[0].previousStand)
      : previousArea;
    const needsVerify = Boolean(event.verificationRequired);
    return (
      <div className={`w-full bg-[var(--theme-card)] border-2 rounded-2xl shadow-xl p-4 text-[var(--theme-text)] ${needsVerify ? 'border-amber-500/70' : 'border-rose-500'}`}>
        <div className="flex items-start justify-between gap-2">
          <div className={`flex items-center gap-2 font-mono text-xs font-bold ${needsVerify ? 'text-amber-500' : 'text-rose-400'}`}>
            {needsVerify ? <AlertTriangle className="w-4 h-4" aria-hidden="true" /> : <BellRing className="w-4 h-4" aria-hidden="true" />}
            <span>{needsVerify ? `${operationLabel} VERIFY STATUS` : `${operationLabel} ${headline}`}</span>
          </div>
          <span className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{formatDxbTime(lastUpdatedAt)}</span>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-3">
          <div className="text-xl font-black font-mono">{event.flightNumber}</div>
          <div className="text-xs font-mono text-[var(--theme-text-secondary)]">{event.operationalDate}</div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-lg bg-[var(--theme-card-secondary)] p-2">
            <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{consolidation ? 'ORIGINAL' : 'PREVIOUS'} {primaryFieldLabel}</div>
            <div className="font-mono font-bold text-lg">{originalGate}</div>
            <div className="text-[10px] text-[var(--theme-text-secondary)]">{originalArea}</div>
          </div>
          <div className={`rounded-lg border p-2 ${needsVerify ? 'bg-amber-500/10 border-amber-500/30' : 'bg-rose-500/10 border-rose-500/30'}`}>
            <div className={`text-[10px] font-mono ${needsVerify ? 'text-amber-500' : 'text-rose-400'}`}>LATEST {primaryFieldLabel}</div>
            <div className={`font-mono font-black text-lg ${needsVerify ? 'text-amber-500' : 'text-rose-400'}`}>{latestGate}</div>
            <div className="text-[10px] text-[var(--theme-text-secondary)]">{newArea}</div>
          </div>
        </div>
        {consolidation && (
          <div className="mt-2 text-xs text-[var(--theme-text-secondary)] font-mono">
            Changes recorded: {changeCount} · Last updated: {formatDxbTime(lastUpdatedAt)}
          </div>
        )}
        {!consolidation && changeKind === 'GATE_AND_STAND' && (
          <div className="mt-2 text-xs text-[var(--theme-text-secondary)] font-mono">
            Stand: {event.previousStand || 'Unassigned'} → {event.newStand || 'Unassigned'}
          </div>
        )}
        {!consolidation && changeCount === 1 && (
          <div className="mt-2 text-[10px] font-mono text-[var(--theme-text-secondary)]">Changes recorded: 1 · Last updated: {formatDxbTime(lastUpdatedAt)}</div>
        )}
        <div className="mt-2 text-[10px] font-mono text-amber-400">
          {acked
            ? 'ACKNOWLEDGED'
            : needsVerify
              ? (event.verificationReason || 'VERIFY STATUS BEFORE ACTING')
              : 'AWAITING ACKNOWLEDGEMENT'}
        </div>
        <button
          type="button"
          disabled={acking || acked}
          onClick={() => {
            if (consolidation && onAcknowledgeMany) onAcknowledgeMany(consolidation.events.map((e) => e.eventId));
            else onAcknowledge(event.eventId);
          }}
          className="mt-3 w-full min-h-[40px] scroll-mb-24 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <Check className="w-4 h-4" />
          {acked ? 'ACKNOWLEDGED' : acking ? 'Saving…' : 'ACKNOWLEDGE'}
        </button>
      </div>
    );
  }

  const gateChanged = (event.previousGate || '') !== (event.newGate || '');
  const standChanged = (event.previousStand || '') !== (event.newStand || '');
  const gateDetails = resolveGateChangeDetails(event);

  return (
    <article className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] p-3 sm:p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono font-bold text-base text-[var(--theme-text)]">{event.flightNumber}</span>
            <span className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${event.operation === 'ARRIVAL' ? 'text-emerald-500 border-emerald-500/40 bg-emerald-500/10' : 'text-sky-500 border-sky-500/40 bg-sky-500/10'}`}>
              {event.operation}
            </span>
            <span className="text-[11px] font-mono text-[var(--theme-text-secondary)]">{event.operationalDate}</span>
            <span className="text-[11px] font-mono text-[var(--theme-text-secondary)]">Change #{event.changeSequence}</span>
            {event.lifecycle && (
              <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border border-[var(--theme-border)] bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]">
                {event.lifecycle}
              </span>
            )}
            {event.flightStatus && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--theme-border)] bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]">
                {event.flightStatus}
              </span>
            )}
            {event.verificationRequired && (
              <span
                title={event.verificationReason || 'Status unavailable or stale — verify gate status'}
                className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border border-amber-500/50 bg-amber-500/15 text-amber-500 flex items-center gap-1"
              >
                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                VERIFY STATUS
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-[var(--theme-text-secondary)] font-mono">
            {event.operation === 'ARRIVAL' ? `From ${event.origin || '—'}` : `To ${event.destination || '—'}`}
            {event.scheduledTime ? ` · ${event.operation === 'ARRIVAL' ? 'STA' : 'STD'} ${formatDxbClockOnly(event.scheduledTime)}` : ''}
          </div>
        </div>
        <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">{formatDxbTime(event.detectedAt)}</div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-mono">
        <span className="px-2 py-1 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
          {changeKind === 'STAND' ? 'Stand' : 'Gate'}: <strong>{gateChanged ? (event.previousGate || 'Unassigned') : (event.previousStand || 'Unassigned')}</strong>
          {' → '}
          <strong className="text-rose-400">{gateChanged ? (event.newGate || 'Unassigned') : (event.newStand || 'Unassigned')}</strong>
        </span>
        {!gateChanged && standChanged && (gateDetails.previousGate || gateDetails.newGate) && (
          <span className="px-2 py-1 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
            Gate: <strong>{gateDetails.previousGate || 'Unassigned'}</strong> → <strong className="text-rose-400">{gateDetails.newGate || 'Unassigned'}</strong>
          </span>
        )}
        <span className="px-2 py-1 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
          Area: <strong>{previousArea}</strong> → <strong className="text-rose-400">{newArea}</strong>
        </span>
        {gateChanged && standChanged && (
          <span className="px-2 py-1 rounded bg-[var(--theme-badge-bg)] border border-[var(--theme-border)]">
            Stand: <strong>{event.previousStand || 'Unassigned'}</strong> → <strong>{event.newStand || 'Unassigned'}</strong>
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
          {event.lifecycle === 'ARCHIVED' ? (
            <span>ARCHIVED RECORD</span>
          ) : acked ? (
            <span className="text-emerald-400">
              ACKNOWLEDGED by {event.acknowledgements.find((a) => a.userId === userId)?.userName || 'Operator'} at{' '}
              {formatDxbTime(event.acknowledgements.find((a) => a.userId === userId)?.acknowledgedAt)}
            </span>
          ) : event.verificationRequired ? (
            <span className="text-amber-400">{event.verificationReason || 'Status unavailable — verify gate status'}</span>
          ) : event.suppressedReason ? (
            <span>NOTIFICATION STOPPED ({event.suppressedReason}) · Saved in history</span>
          ) : event.lifecycle === 'EXPIRED' ? (
            <span>NOTIFICATION CLOSED · Saved in history</span>
          ) : (
            <span className="text-amber-400">AWAITING ACKNOWLEDGEMENT</span>
          )}
          {event.acknowledgements.length > 0 && (
            <span className="ml-2">
              ({event.acknowledgements.length} acknowledgement{event.acknowledgements.length === 1 ? '' : 's'})
            </span>
          )}
        </div>
        {!acked && event.lifecycle !== 'ARCHIVED' && event.lifecycle !== 'EXPIRED' && (
          <button
            type="button"
            disabled={acking}
            onClick={() => onAcknowledge(event.eventId)}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            {acking ? 'Saving…' : 'ACKNOWLEDGE'}
          </button>
        )}
      </div>
    </article>
  );
};

export const GateChangeMonitor: React.FC<GateChangeMonitorProps> = ({
  currentUser,
  airlineFilter = 'ALL',
  terminalFilter = 'ALL',
  shiftFilter = 'CURRENT',
  compactInline = false,
}) => {
  const activeUserId = useActiveUserId();
  const userId = String(currentUser?.id || activeUserId || 'operator').trim() || 'operator';
  const userName = String(currentUser?.name || currentUser?.email || 'Operator').trim() || 'Operator';

  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<GateMonitorSummary | null>(null);
  const [events, setEvents] = useState<GateChangeEvent[]>([]);
  const [filter, setFilter] = useState<MonitorFilter>('ALL');
  const [changeKindFilter, setChangeKindFilter] = useState<ChangeKindFilter>('ALL');
  const [lifecycleFilter, setLifecycleFilter] = useState<LifecycleFilter>('ALL');
  const [lifecycleRecords, setLifecycleRecords] = useState<GateChangeEvent[]>([]);
  const [lifecycleLoading, setLifecycleLoading] = useState(false);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [ackingGroupKey, setAckingGroupKey] = useState<string | null>(null);
  const [ackingAll, setAckingAll] = useState(false);
  const [confirmAckAllSource, setConfirmAckAllSource] = useState<'banner' | 'modal' | null>(null);
  const [handoffCopied, setHandoffCopied] = useState(false);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<string[]>([]);
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  const [alertSlot, setAlertSlot] = useState<HTMLElement | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const lastSyncRef = useRef<string>('');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const handoffTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setHeaderSlot(document.getElementById('gate-monitor-header-slot'));
    setAlertSlot(document.getElementById('gate-monitor-alert-slot'));
  }, []);

  // Full load replaces the list; incremental load asks only for events changed since the last server time.
  const loadData = useCallback(async (full = false) => {
    try {
      setRefreshing(true);
      const sinceIso = !full && lastSyncRef.current ? lastSyncRef.current : '';
      let eventsUrl = `/api/gate-monitor/events?userId=${encodeURIComponent(userId)}&limit=${sinceIso ? 300 : 1000}`;
      if (sinceIso) {
        const sinceMs = Date.parse(sinceIso);
        const overlapIso = Number.isFinite(sinceMs) ? new Date(Math.max(0, sinceMs - 2000)).toISOString() : sinceIso;
        eventsUrl += `&since=${encodeURIComponent(overlapIso)}`;
      }
      const scopeQuery =
        `userId=${encodeURIComponent(userId)}` +
        `&airline=${encodeURIComponent(String(airlineFilter))}` +
        `&terminal=${encodeURIComponent(String(terminalFilter))}` +
        `&shift=${encodeURIComponent(String(shiftFilter))}`;
      const activeUrl = `/api/gate-monitor/events?active=1&limit=200&${scopeQuery}`;
      // Scope history and acknowledged entries keep older records visible after a reload.
      const scopedHistoryUrl = `/api/gate-monitor/events?limit=1000&${scopeQuery}`;
      const acknowledgedHistoryUrl = `/api/gate-monitor/events?status=ACKNOWLEDGED&limit=1000&${scopeQuery}`;
      const [summaryRes, eventsRes, activeRes, scopedRes, acknowledgedRes] = await Promise.all([
        fetch(`/api/gate-monitor/summary?${scopeQuery}`, { cache: 'no-store' }),
        fetch(eventsUrl, { cache: 'no-store' }),
        sinceIso ? Promise.resolve(null) : fetch(activeUrl, { cache: 'no-store' }),
        sinceIso ? Promise.resolve(null) : fetch(scopedHistoryUrl, { cache: 'no-store' }),
        sinceIso ? Promise.resolve(null) : fetch(acknowledgedHistoryUrl, { cache: 'no-store' }),
      ]);
      if (!summaryRes.ok || !eventsRes.ok || (activeRes && !activeRes.ok) || (scopedRes && !scopedRes.ok) || (acknowledgedRes && !acknowledgedRes.ok)) throw new Error('Gate monitor API unavailable');
      const summaryJson = await summaryRes.json();
      const eventsJson = await eventsRes.json();
      const activeJson = activeRes ? await activeRes.json() : { events: [] };
      const scopedJson = scopedRes ? await scopedRes.json() : { events: [] };
      const acknowledgedJson = acknowledgedRes ? await acknowledgedRes.json() : { events: [] };
      const historyEvents: GateChangeEvent[] = Array.isArray(eventsJson.events) ? eventsJson.events : [];
      const activeEvents: GateChangeEvent[] = Array.isArray(activeJson.events) ? activeJson.events : [];
      const scopedHistoryEvents: GateChangeEvent[] = Array.isArray(scopedJson.events) ? scopedJson.events : [];
      const acknowledgedHistoryEvents: GateChangeEvent[] = Array.isArray(acknowledgedJson.events) ? acknowledgedJson.events : [];
      setSummary(summaryJson);
      if (!sinceIso) {
        // Active and acknowledged events can be older than the newest global history page, so merge them explicitly.
        const byId = new Map<string, GateChangeEvent>();
        for (const e of historyEvents) byId.set(e.eventId, e);
        for (const e of scopedHistoryEvents) byId.set(e.eventId, e);
        for (const e of acknowledgedHistoryEvents) byId.set(e.eventId, e);
        for (const e of activeEvents) byId.set(e.eventId, e);
        const merged = Array.from(byId.values())
          .sort((a, b) => (Date.parse(b.detectedAt) || 0) - (Date.parse(a.detectedAt) || 0));
        setEvents(merged);
        setDismissedAlertIds([]);
      } else {
        const incoming = historyEvents;
        setEvents((prev) => {
          const byId = new Map(prev.map((e) => [e.eventId, e]));
          for (const e of incoming) byId.set(e.eventId, e);
          return Array.from(byId.values())
            .sort((a, b) => (Date.parse(b.detectedAt) || 0) - (Date.parse(a.detectedAt) || 0))
            .slice(0, 5000);
        });
      }
      lastSyncRef.current = typeof summaryJson?.serverTime === 'string' && summaryJson.serverTime
        ? summaryJson.serverTime
        : new Date().toISOString();
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load gate monitor');
    } finally {
      setRefreshing(false);
    }
  }, [userId, airlineFilter, terminalFilter, shiftFilter]);

  useEffect(() => {
    lastSyncRef.current = '';
    loadData(true);
    // WebSocket gate_change:update drives live refresh; this timer is a reconciliation fallback.
    const timer = setInterval(() => loadData(false), 30000);
    const clock = setInterval(() => setNowMs(Date.now()), 30000);
    const onWs = () => loadData(false);
    window.addEventListener('dxb:gate-change-ws', onWs);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
      window.removeEventListener('dxb:gate-change-ws', onWs);
    };
  }, [loadData]);

  useEffect(() => {
    if (open) loadData(true);
    else setConfirmAckAllSource(null);
  }, [open, loadData]);

  useEffect(() => {
    setConfirmAckAllSource(null);
  }, [airlineFilter, terminalFilter, shiftFilter]);

  useEffect(() => () => {
    if (handoffTimerRef.current !== null) window.clearTimeout(handoffTimerRef.current);
  }, []);

  // Dialog focus, scroll lock, Escape close, and Tab containment.
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.setTimeout(() => {
      const closeButton = dialogRef.current?.querySelector<HTMLElement>('[data-gate-monitor-close]');
      (closeButton || dialogRef.current)?.focus();
    }, 0);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [open]);

  // History keeps all scoped gate/stand changes including departed flights; active alerts apply the 4h window & status suppression.
  const scopedEvents = useMemo(
    () => events.filter((e) => eventMatchesGateMonitorScope(e, airlineFilter, terminalFilter, shiftFilter, nowMs)),
    [events, airlineFilter, terminalFilter, shiftFilter, nowMs]
  );

  const scopeLabel = useMemo(
    () => `${describeGateMonitorScope(airlineFilter, terminalFilter)} · ${describeShiftScope(shiftFilter, nowMs)}`,
    [airlineFilter, terminalFilter, shiftFilter, nowMs]
  );

  // Active alerts: genuine gate changes only, inside 4h pre-departure window, not Gate Open/Boarding/Final Call/Departed/Cancelled, verified status.
  const pendingEvents = useMemo(
    () => scopedEvents.filter((e) => !isAcknowledgedBy(e, userId) && isActiveGateChangeAlert(e, nowMs)),
    [scopedEvents, userId, nowMs]
  );

  // Canonical pending flights in current scope (matches bell badge, modal pill, KPI card, and inline banner).
  const allPendingAlertGroups = useMemo(
    () => consolidateActiveGateAlerts(pendingEvents, nowMs),
    [pendingEvents, nowMs]
  );

  // One active notification per flight for the inline banner, confirmed changes first then VERIFY STATUS.
  const alertGroups = useMemo(() => {
    const visiblePending = pendingEvents.filter((e) => !dismissedAlertIds.includes(e.eventId));
    return consolidateActiveGateAlerts(visiblePending, nowMs).sort((a, b) => {
      const aVerify = a.latestEvent.verificationRequired ? 1 : 0;
      const bVerify = b.latestEvent.verificationRequired ? 1 : 0;
      if (aVerify !== bVerify) return aVerify - bVerify;
      return (Date.parse(b.lastDetectedAt) || 0) - (Date.parse(a.lastDetectedAt) || 0);
    });
  }, [pendingEvents, dismissedAlertIds, nowMs]);

  const visibleAlertGroups = useMemo(() => alertGroups.slice(0, 2), [alertGroups]);
  const pendingFlightCount = allPendingAlertGroups.length;
  const visiblePendingFlightCount = alertGroups.length;
  const confirmedPendingGroups = useMemo(
    () => allPendingAlertGroups.filter((g) => !g.latestEvent.verificationRequired),
    [allPendingAlertGroups]
  );
  const verifyPendingGroups = useMemo(
    () => allPendingAlertGroups.filter((g) => Boolean(g.latestEvent.verificationRequired)),
    [allPendingAlertGroups]
  );
  const pendingArrivalFlightCount = useMemo(
    () => allPendingAlertGroups.filter((g) => g.latestEvent.operation === 'ARRIVAL').length,
    [allPendingAlertGroups]
  );
  const pendingDepartureFlightCount = useMemo(
    () => allPendingAlertGroups.filter((g) => g.latestEvent.operation === 'DEPARTURE').length,
    [allPendingAlertGroups]
  );

  // History source: lifecycle filter loads matching records from the server, including archived history.
  useEffect(() => {
    if (!open || lifecycleFilter === 'ALL') {
      setLifecycleRecords([]);
      setLifecycleLoading(false);
      return;
    }
    let cancelled = false;
    const run = async () => {
      try {
        setLifecycleLoading(true);
        const q =
          `lifecycle=${encodeURIComponent(lifecycleFilter)}&limit=500` +
          `&airline=${encodeURIComponent(String(airlineFilter))}` +
          `&terminal=${encodeURIComponent(String(terminalFilter))}` +
          `&shift=${encodeURIComponent(String(shiftFilter))}`;
        const res = await fetch(`/api/gate-monitor/events?${q}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Could not load lifecycle history');
        const json = await res.json();
        if (!cancelled) setLifecycleRecords(Array.isArray(json.events) ? json.events : []);
      } catch (err: any) {
        if (!cancelled) setError(err?.message || 'Could not load lifecycle history');
      } finally {
        if (!cancelled) setLifecycleLoading(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [open, lifecycleFilter, airlineFilter, terminalFilter, shiftFilter, refreshCounter]);

  const historyEvents = useMemo(() => {
    if (lifecycleFilter === 'ALL') return scopedEvents;
    return lifecycleRecords.filter((e) =>
      eventMatchesGateMonitorScope(e, airlineFilter, terminalFilter, shiftFilter, nowMs)
    );
  }, [scopedEvents, lifecycleFilter, lifecycleRecords, airlineFilter, terminalFilter, shiftFilter, nowMs]);

  const needsVerifyHistoryCount = useMemo(
    () => historyEvents.filter((e) => Boolean(e.verificationRequired)).length,
    [historyEvents]
  );

  const visibleEvents = useMemo(() => {
    const q = searchText.trim().toUpperCase().replace(/\s+/g, '');
    const today = dxbDateString(new Date(nowMs).toISOString());
    return historyEvents.filter((e) => {
      if (lifecycleFilter !== 'ALL' && e.lifecycle !== lifecycleFilter) return false;
      if (filter === 'ARRIVALS' && e.operation !== 'ARRIVAL') return false;
      if (filter === 'DEPARTURES' && e.operation !== 'DEPARTURE') return false;
      if (filter === 'UNACKNOWLEDGED' && isAcknowledgedBy(e, userId)) return false;
      if (filter === 'ACKNOWLEDGED' && !isAcknowledgedBy(e, userId)) return false;
      if (filter === 'NEEDS_VERIFY' && !e.verificationRequired) return false;
      if (filter === 'TODAY' && dxbDateString(e.detectedAt) !== today && e.operationalDate !== today) return false;
      if (changeKindFilter !== 'ALL' && getChangeKind(e) !== changeKindFilter) return false;
      if (q) {
        const haystack = [
          e.flightNumber,
          e.previousGate,
          e.newGate,
          e.previousStand,
          e.newStand,
          e.origin,
          e.destination,
        ].join('|').toUpperCase().replace(/\s+/g, '');
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [historyEvents, lifecycleFilter, filter, changeKindFilter, searchText, userId, nowMs]);

  const arrivalHistoryEvents = visibleEvents.filter((e) => e.operation === 'ARRIVAL');
  const departureHistoryEvents = visibleEvents.filter((e) => e.operation === 'DEPARTURE');

  // One acknowledgement path for single, grouped, and bulk actions. Only accepted events are dismissed.
  const acknowledgeEventIds = useCallback(async (eventIds: string[]) => {
    if (eventIds.length === 0) return;
    const results = await Promise.all(eventIds.map(async (eventId) => {
      try {
        const res = await fetch('/api/gate-monitor/acknowledge', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(currentUser?.id ? { 'x-operator-id': currentUser.id } : {}),
          },
          body: JSON.stringify({ eventId, userId, userName }),
        });
        let json: any = null;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
        if (!res.ok || !json?.success) {
          return { eventId, ok: false, error: json?.error || `Server returned ${res.status}` };
        }
        return { eventId, ok: true, error: '' };
      } catch (err: any) {
        return { eventId, ok: false, error: err?.message || 'Network error' };
      }
    }));
    const succeededIds = results.filter((r) => r.ok).map((r) => r.eventId);
    const failed = results.filter((r) => !r.ok);
    if (succeededIds.length > 0) {
      setDismissedAlertIds((prev) => Array.from(new Set([...prev, ...succeededIds])));
    }
    await loadData(true);
    setRefreshCounter((c) => c + 1);
    if (failed.length > 0) {
      setError(eventIds.length === 1
        ? `Acknowledgement failed: ${failed[0].error}`
        : `${failed.length} of ${eventIds.length} acknowledgements failed: ${failed[0].error}`);
    } else {
      setError(null);
    }
  }, [currentUser?.id, loadData, userId, userName]);

  const handleAcknowledge = useCallback(async (eventId: string) => {
    setAckingId(eventId);
    try {
      await acknowledgeEventIds([eventId]);
    } finally {
      setAckingId(null);
    }
  }, [acknowledgeEventIds]);

  const handleAcknowledgeGroup = useCallback(async (groupKey: string, eventIds: string[]) => {
    if (eventIds.length === 0) return;
    setAckingGroupKey(groupKey);
    try {
      await acknowledgeEventIds(eventIds);
    } finally {
      setAckingGroupKey(null);
    }
  }, [acknowledgeEventIds]);

  const handleAcknowledgeAll = useCallback(async () => {
    const eventIds = pendingEvents.map((e) => e.eventId);
    if (eventIds.length === 0) return;
    setConfirmAckAllSource(null);
    setAckingAll(true);
    try {
      await acknowledgeEventIds(eventIds);
    } finally {
      setAckingAll(false);
    }
  }, [acknowledgeEventIds, pendingEvents]);

  const requestAcknowledgeAll = useCallback((source: 'banner' | 'modal') => {
    if (pendingEvents.length === 0 || ackingAll) return;
    if (pendingFlightCount <= 1) {
      void handleAcknowledgeAll();
      return;
    }
    setConfirmAckAllSource(source);
  }, [ackingAll, handleAcknowledgeAll, pendingEvents.length, pendingFlightCount]);

  const handleCopyHandoffSummary = useCallback(async () => {
    const timestamp = formatDxbTime(new Date(nowMs).toISOString());
    const topConfirmed = confirmedPendingGroups.slice(0, 8).map((g) => {
      const e = g.latestEvent;
      return `${e.flightNumber} (${e.operation === 'ARRIVAL' ? 'ARR' : 'DEP'}): ${g.originalGate || e.previousGate || '—'} -> ${g.latestGate || e.newGate || '—'}`;
    });
    const topVerify = verifyPendingGroups.slice(0, 5).map((g) => {
      const e = g.latestEvent;
      return `${e.flightNumber} (${e.operation === 'ARRIVAL' ? 'ARR' : 'DEP'}): ${g.originalGate || e.previousGate || '—'} -> ${g.latestGate || e.newGate || '—'} [VERIFY STATUS]`;
    });
    const lines = [
      `DXB OPS Gate Change Handoff (${timestamp})`,
      `Scope: ${scopeLabel}`,
      `Pending flights: ${pendingFlightCount} (${pendingEvents.length} changes) — ${pendingArrivalFlightCount} ARR, ${pendingDepartureFlightCount} DEP`,
      `Confirmed: ${confirmedPendingGroups.length} | Verify status: ${verifyPendingGroups.length}`,
    ];
    if (topConfirmed.length > 0) {
      lines.push('', 'Confirmed unacknowledged:', ...topConfirmed);
      if (confirmedPendingGroups.length > topConfirmed.length) {
        lines.push(`... +${confirmedPendingGroups.length - topConfirmed.length} more confirmed`);
      }
    }
    if (topVerify.length > 0) {
      lines.push('', 'Needs status verification:', ...topVerify);
      if (verifyPendingGroups.length > topVerify.length) {
        lines.push(`... +${verifyPendingGroups.length - topVerify.length} more to verify`);
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setHandoffCopied(true);
      if (handoffTimerRef.current !== null) window.clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = window.setTimeout(() => setHandoffCopied(false), 2200);
    } catch {
      setError('Could not copy handoff summary to clipboard.');
    }
  }, [
    confirmedPendingGroups,
    nowMs,
    pendingArrivalFlightCount,
    pendingDepartureFlightCount,
    pendingEvents.length,
    pendingFlightCount,
    scopeLabel,
    verifyPendingGroups,
  ]);

  const pendingTransitionCount = pendingEvents.length;
  const hasOnlyVerifyPending = confirmedPendingGroups.length === 0 && verifyPendingGroups.length > 0;

  const compactAlertContent = visibleAlertGroups.length > 0 ? (
    <div
      role="region"
      aria-label="Gate change alerts"
      className={`rounded-xl border bg-[var(--theme-card)] px-3 py-2.5 ${
        hasOnlyVerifyPending ? 'border-amber-500/45' : 'border-rose-500/40'
      }`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3">
        <span className={`flex items-center gap-1.5 text-xs font-mono font-bold shrink-0 ${
          hasOnlyVerifyPending ? 'text-amber-500' : 'text-rose-500'
        }`}>
          {hasOnlyVerifyPending ? <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" /> : <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />}
          <span>
            GATE CHANGES · {visiblePendingFlightCount} {visiblePendingFlightCount === 1 ? 'flight' : 'flights'}
          </span>
          {verifyPendingGroups.length > 0 && confirmedPendingGroups.length > 0 && (
            <button
              type="button"
              onClick={() => { setFilter('NEEDS_VERIFY'); setOpen(true); }}
              className="ml-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-500 text-[10px] font-bold hover:bg-amber-500/25 cursor-pointer"
            >
              {verifyPendingGroups.length} verify
            </button>
          )}
        </span>
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 sm:flex-1">
          {visibleAlertGroups.map((group) => {
            const event = group.latestEvent;
            const needsVerify = Boolean(event.verificationRequired);
            const fromGate = group.originalGate || event.previousGate || 'Unassigned';
            const toGate = group.latestGate || event.newGate || 'Unassigned';
            const busy = ackingGroupKey === group.key || group.events.some((e) => ackingId === e.eventId);
            return (
              <span
                key={group.key}
                title={needsVerify ? (event.verificationReason || 'Verify gate status') : `${group.changeCount} change${group.changeCount === 1 ? '' : 's'} recorded`}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-mono whitespace-nowrap ${
                  needsVerify
                    ? 'border-amber-500/45 bg-amber-500/10'
                    : 'border-[var(--theme-border)] bg-[var(--theme-card-secondary)]'
                }`}
              >
                <span className="font-bold text-[var(--theme-text)]">{event.flightNumber}</span>
                <span className="text-[var(--theme-text-secondary)]">{fromGate} → {toGate}</span>
                {needsVerify && (
                  <span className="text-[9px] font-bold uppercase text-amber-500">Verify</span>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAcknowledgeGroup(group.key, group.events.map((e) => e.eventId))}
                  aria-label={`Acknowledge gate change for ${event.flightNumber}`}
                  className={`min-h-[24px] px-1.5 rounded border disabled:opacity-60 text-[10px] font-bold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                    needsVerify
                      ? 'border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-500'
                      : 'border-rose-500/50 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500'
                  }`}
                >
                  {busy ? 'Saving…' : 'Ack'}
                </button>
              </span>
            );
          })}
          {visiblePendingFlightCount > visibleAlertGroups.length && (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="min-h-[28px] px-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-[11px] font-mono font-bold text-amber-500 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              +{visiblePendingFlightCount - visibleAlertGroups.length} more
            </button>
          )}
        </div>
        <div className="flex w-full items-center gap-1.5 shrink-0 sm:ml-auto sm:w-auto">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex-1 sm:flex-none min-h-[32px] px-2.5 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-xs font-semibold text-[var(--theme-text)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            Review all
          </button>
          {confirmAckAllSource === 'banner' ? (
            <>
              <button
                type="button"
                disabled={ackingAll}
                onClick={handleAcknowledgeAll}
                className="flex-1 sm:flex-none min-h-[32px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              >
                {ackingAll ? 'Saving…' : `Confirm (${pendingFlightCount})`}
              </button>
              <button
                type="button"
                onClick={() => setConfirmAckAllSource(null)}
                className="min-h-[32px] px-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-xs font-semibold text-[var(--theme-text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={ackingAll}
              onClick={() => requestAcknowledgeAll('banner')}
              title={`Acknowledge ${pendingFlightCount} pending flight${pendingFlightCount === 1 ? '' : 's'} (${pendingTransitionCount} recorded change${pendingTransitionCount === 1 ? '' : 's'})`}
              className="flex-1 sm:flex-none min-h-[32px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              {ackingAll ? 'Saving…' : `Acknowledge All (${pendingFlightCount})`}
            </button>
          )}
        </div>
      </div>
    </div>
  ) : null;

  const alertContent = visibleAlertGroups.length > 0 ? (
    compactInline ? compactAlertContent : (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
      {visibleAlertGroups.map((group) => (
        <EventCard
          key={group.key}
          event={group.latestEvent}
          userId={userId}
          compact
          consolidation={group}
          acking={ackingGroupKey === group.key || group.events.some((e) => ackingId === e.eventId)}
          onAcknowledge={handleAcknowledge}
          onAcknowledgeMany={(ids) => handleAcknowledgeGroup(group.key, ids)}
        />
      ))}
      {visiblePendingFlightCount > visibleAlertGroups.length && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="lg:col-span-2 justify-self-start text-xs font-mono font-bold px-3 py-1.5 scroll-mb-24 rounded-lg bg-[var(--theme-card)] border border-[var(--theme-border)] text-amber-400 cursor-pointer"
        >
          +{visiblePendingFlightCount - visibleAlertGroups.length} more pending flight{visiblePendingFlightCount - visibleAlertGroups.length === 1 ? '' : 's'}
        </button>
      )}
      {pendingFlightCount > 0 && (
        confirmAckAllSource === 'banner' ? (
          <div className="lg:col-span-2 justify-self-start flex items-center gap-2">
            <button
              type="button"
              disabled={ackingAll}
              onClick={handleAcknowledgeAll}
              className="text-xs font-mono font-bold px-3 py-1.5 scroll-mb-24 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white cursor-pointer"
            >
              {ackingAll ? 'Saving…' : `Confirm ack ${pendingFlightCount} flights (${pendingTransitionCount} changes)`}
            </button>
            <button
              type="button"
              onClick={() => setConfirmAckAllSource(null)}
              className="text-xs font-mono font-semibold px-3 py-1.5 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] text-[var(--theme-text-secondary)] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={ackingAll}
            onClick={() => requestAcknowledgeAll('banner')}
            className="lg:col-span-2 justify-self-start text-xs font-mono font-bold px-3 py-1.5 scroll-mb-24 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white cursor-pointer"
          >
            {ackingAll ? 'Saving…' : `Acknowledge All (${pendingFlightCount})`}
          </button>
        )
      )}
    </div>
    )
  ) : null;

  const launcherButton = (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label={`Open Gate Change Monitor — ${pendingFlightCount} pending flight${pendingFlightCount === 1 ? '' : 's'} (${pendingTransitionCount} change${pendingTransitionCount === 1 ? '' : 's'})`}
      title={`Gate Change Monitor — ${pendingFlightCount} pending flight${pendingFlightCount === 1 ? '' : 's'} (${pendingTransitionCount} change${pendingTransitionCount === 1 ? '' : 's'})`}
      className={`relative flex items-center justify-center p-2 sm:p-2.5 rounded-lg sm:rounded-xl border transition-all cursor-pointer shrink-0 ${
        confirmedPendingGroups.length > 0
          ? 'bg-rose-600 hover:bg-rose-500 border-rose-400 text-white shadow-md shadow-rose-600/30'
          : verifyPendingGroups.length > 0
            ? 'bg-amber-500 hover:bg-amber-400 border-amber-400 text-[var(--theme-on-warning)] shadow-md shadow-amber-500/25'
            : 'bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] border-[var(--theme-border)] text-[var(--theme-text)]'
      }`}
    >
      {pendingFlightCount > 0 ? <BellRing className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${confirmedPendingGroups.length > 0 ? 'animate-pulse' : ''}`} /> : <Bell className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
      <span className={`absolute -top-1 -right-1 sm:-top-1.5 sm:-right-1.5 min-w-[16px] h-[16px] sm:min-w-[18px] sm:h-[18px] px-1 rounded-full text-[9px] sm:text-[10px] font-mono font-bold leading-[16px] sm:leading-[18px] text-center tabular-nums ${
        confirmedPendingGroups.length > 0
          ? 'bg-white text-rose-600 shadow-sm'
          : verifyPendingGroups.length > 0
            ? 'bg-slate-950 text-amber-400 shadow-sm'
            : 'bg-[var(--theme-badge-bg)] text-[var(--theme-text-secondary)]'
      }`}>
        {pendingFlightCount}
      </span>
    </button>
  );

  return (
    <>
      {/* Pending gate-change alerts render inline above the panels, so they do not cover controls. */}
      {alertSlot && alertContent ? createPortal(<div className={compactInline ? 'mb-3' : 'mb-3 pb-24 sm:pb-4'}>{alertContent}</div>, alertSlot) : null}

      {/* Header launcher (renders only into the header slot; no floating fallback). */}
      {headerSlot ? createPortal(launcherButton, headerSlot) : null}

      {open && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/60 p-2 sm:p-4"
          onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="gate-change-monitor-title"
            tabIndex={-1}
            data-testid="gate-change-monitor-dialog"
            className="w-[min(1120px,100%)] h-[min(88vh,880px)] max-h-[calc(100vh-1rem)] sm:max-h-[calc(100vh-2rem)] bg-[var(--theme-modal)] border border-[var(--theme-border)] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-[var(--theme-text)] focus:outline-none"
          >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-[var(--theme-border)] bg-[var(--theme-toolbar)] flex flex-col gap-2.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-500 shrink-0">
                    <BellRing className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 id="gate-change-monitor-title" className="text-sm sm:text-base font-bold tracking-tight text-[var(--theme-text)]">
                        Gate Change Monitor
                      </h2>
                      {summary && (
                        <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                          summary.monitoringStatus === 'ACTIVE' ? 'text-emerald-500' : 'text-rose-500'
                        }`}>
                          <span
                            aria-hidden="true"
                            className={`w-1.5 h-1.5 rounded-full ${
                              summary.monitoringStatus === 'ACTIVE' ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                          {summary.monitoringStatus === 'ACTIVE' ? 'Monitoring active' : 'Monitoring unavailable'}
                        </span>
                      )}
                      <span className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md border tabular-nums ${
                        confirmedPendingGroups.length > 0
                          ? 'text-rose-500 border-rose-500/40 bg-rose-500/10'
                          : verifyPendingGroups.length > 0
                            ? 'text-amber-500 border-amber-500/40 bg-amber-500/10'
                            : 'text-[var(--theme-text-secondary)] border-[var(--theme-border)] bg-[var(--theme-card-secondary)]'
                      }`}>
                        {pendingFlightCount} pending {pendingFlightCount === 1 ? 'flight' : 'flights'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--theme-text-secondary)]" title={`Alerts follow main filters: ${scopeLabel}`}>
                      Scope: {scopeLabel}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setRefreshCounter((c) => c + 1);
                      loadData(true);
                    }}
                    aria-label="Refresh gate changes"
                    title="Refresh gate changes"
                    className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] hover:bg-[var(--theme-hover)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span className="hidden lg:inline">Refresh</span>
                  </button>
                  <a
                    href="/api/gate-monitor/export"
                    download
                    aria-label="Export gate change history to Excel"
                    title="Export Excel"
                    className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg bg-[var(--theme-card-secondary)] border border-[var(--theme-border)] hover:bg-[var(--theme-hover)] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden lg:inline">Export Excel</span>
                  </a>
                  {confirmAckAllSource === 'modal' ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={ackingAll || pendingEvents.length === 0}
                        onClick={handleAcknowledgeAll}
                        aria-label={`Confirm acknowledging all ${pendingFlightCount} pending flights`}
                        className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{ackingAll ? 'Saving…' : `Confirm (${pendingFlightCount})`}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAckAllSource(null)}
                        className="min-h-[36px] px-2.5 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] text-xs font-semibold text-[var(--theme-text-secondary)] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={ackingAll || pendingEvents.length === 0}
                      onClick={() => requestAcknowledgeAll('modal')}
                      aria-label={ackingAll ? 'Saving acknowledgements' : `Acknowledge all ${pendingFlightCount} pending flights (${pendingTransitionCount} changes)`}
                      className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="lg:hidden">{ackingAll ? 'Saving…' : `Ack all (${pendingFlightCount})`}</span>
                      <span className="hidden lg:inline">{ackingAll ? 'Saving…' : `Acknowledge All (${pendingFlightCount})`}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-gate-monitor-close
                    onClick={() => setOpen(false)}
                    aria-label="Close Gate Change Monitor"
                    title="Close"
                    className="min-h-[36px] min-w-[36px] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card-secondary)] hover:bg-[var(--theme-hover)] flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
              {error && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400 font-mono flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {error}
                </div>
              )}

              {summary && summary.monitoringStatus === 'UNAVAILABLE' && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400 font-mono">
                  GATE MONITORING UNAVAILABLE — no authorized feed update was received in the last 5 minutes. No changes are invented.
                </div>
              )}

              {/* Summary */}
              {summary && (
                <>
                  <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    <div className={`rounded-xl border p-3 ${
                      confirmedPendingGroups.length > 0
                        ? 'border-rose-500/40 bg-rose-500/10'
                        : verifyPendingGroups.length > 0
                          ? 'border-amber-500/40 bg-amber-500/10'
                          : 'border-[var(--theme-border)] bg-[var(--theme-card)]'
                    }`}>
                      <dt className="text-[11px] text-[var(--theme-text-secondary)]">Pending flights</dt>
                      <dd className={`mt-0.5 text-2xl font-bold font-mono tabular-nums ${
                        confirmedPendingGroups.length > 0 ? 'text-rose-500' : verifyPendingGroups.length > 0 ? 'text-amber-500' : 'text-[var(--theme-text)]'
                      }`}>
                        {pendingFlightCount}
                      </dd>
                      <div className="text-[10px] font-mono text-[var(--theme-text-secondary)] tabular-nums">
                        {pendingTransitionCount} transition{pendingTransitionCount === 1 ? '' : 's'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] p-3">
                      <dt className="text-[11px] text-[var(--theme-text-secondary)]">Confirmed / Verify</dt>
                      <dd className="mt-0.5 text-2xl font-bold font-mono tabular-nums flex items-baseline gap-1.5">
                        <span className={confirmedPendingGroups.length > 0 ? 'text-rose-500' : 'text-[var(--theme-text)]'}>{confirmedPendingGroups.length}</span>
                        <span className="text-sm font-normal text-[var(--theme-text-secondary)]">/</span>
                        <span className={verifyPendingGroups.length > 0 ? 'text-amber-500' : 'text-[var(--theme-text-secondary)]'}>{verifyPendingGroups.length}</span>
                      </dd>
                      <div className="text-[10px] font-mono text-[var(--theme-text-secondary)]">
                        {pendingArrivalFlightCount} ARR · {pendingDepartureFlightCount} DEP
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] p-3">
                      <dt className="text-[11px] text-[var(--theme-text-secondary)]">Monitored flights</dt>
                      <dd className="mt-0.5 text-2xl font-bold font-mono tabular-nums">{summary.totalMonitored}</dd>
                      <div className="text-[10px] font-mono text-[var(--theme-text-secondary)] tabular-nums">
                        {scopedEvents.length} in history
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] p-3">
                      <dt className="text-[11px] text-[var(--theme-text-secondary)]">Acknowledged in scope</dt>
                      <dd className="mt-0.5 text-2xl font-bold font-mono tabular-nums">
                        {scopedEvents.filter((e) => isAcknowledgedBy(e, userId)).length}
                      </dd>
                      <div className="text-[10px] font-mono text-[var(--theme-text-secondary)] tabular-nums">
                        Global unacked: {summary.pendingAcknowledgements}
                      </div>
                    </div>
                  </dl>

                  {pendingFlightCount > 0 && (
                    <div className="rounded-xl border border-amber-500/35 bg-amber-500/5 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--theme-text-secondary)]">
                        <span className="font-bold text-[var(--theme-text)] uppercase tracking-wide">Shift handoff</span>
                        <span><strong className="text-[var(--theme-text)] tabular-nums">{pendingFlightCount}</strong> unacked flight{pendingFlightCount === 1 ? '' : 's'}</span>
                        <span><strong className="text-emerald-500 tabular-nums">{pendingArrivalFlightCount}</strong> arrivals</span>
                        <span><strong className="text-sky-500 tabular-nums">{pendingDepartureFlightCount}</strong> departures</span>
                        {verifyPendingGroups.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setFilter('NEEDS_VERIFY')}
                            className="text-amber-500 font-semibold hover:underline cursor-pointer"
                          >
                            {verifyPendingGroups.length} verify status
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyHandoffSummary}
                        className="min-h-[30px] px-2.5 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] hover:bg-[var(--theme-hover)] text-[var(--theme-text)] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                      >
                        {handoffCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                        <span>{handoffCopied ? 'Copied!' : 'Copy handoff'}</span>
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-1.5 rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] px-3 py-2.5 text-[11px] font-mono text-[var(--theme-text-secondary)]">
                    <div>
                      Arrivals <strong className="text-[var(--theme-text)] tabular-nums">{summary.arrivalsMonitored}</strong>
                      {' · '}Departures <strong className="text-[var(--theme-text)] tabular-nums">{summary.departuresMonitored}</strong>
                      {' · '}Storage <strong className={summary.storageStatus === 'OK' ? 'text-emerald-500' : 'text-rose-500'}>{summary.storageStatus}</strong>
                    </div>
                    <div>
                      Last feed <strong className="text-[var(--theme-text)]">{formatDxbTime(summary.lastFeedAt)}</strong>
                      {' · '}Last save <strong className="text-[var(--theme-text)]">{formatDxbTime(summary.lastSaveAt)}</strong>
                    </div>
                    <div>
                      Excel export <strong className="text-[var(--theme-text)]">{summary.lastExcelExportAt ? formatDxbTime(summary.lastExcelExportAt) : 'On demand'}</strong>
                    </div>
                  </div>
                </>
              )}

              {/* Filters and search */}
              <div className="rounded-xl border border-[var(--theme-border)] bg-[var(--theme-card)] p-2.5 space-y-2.5">
                <div>
                  <label
                    htmlFor="gate-monitor-search"
                    className="mb-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-[var(--theme-text)]"
                  >
                    <span>Search gate changes</span>
                    <span className="text-[11px] font-normal text-[var(--theme-text-secondary)]">By flight, gate or stand</span>
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--theme-text-secondary)] pointer-events-none" aria-hidden="true" />
                    <input
                      id="gate-monitor-search"
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      aria-label="Search gate change history by flight or gate"
                      placeholder="e.g. EK584 or B32"
                      className="w-full min-h-[44px] pl-10 pr-11 rounded-xl border-2 border-[var(--theme-text-secondary)]/40 bg-[var(--theme-input)] text-sm font-mono text-[var(--theme-text)] placeholder:text-[var(--theme-text-secondary)] shadow-sm transition-colors hover:border-[var(--theme-text-secondary)]/65 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/25"
                    />
                    {searchText && (
                      <button
                        type="button"
                        onClick={() => setSearchText('')}
                        aria-label="Clear gate change search"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
                <div role="group" aria-label="Filter gate changes" className="flex flex-wrap gap-1.5">
                  {([
                    { key: 'ALL', label: 'ALL' },
                    { key: 'ARRIVALS', label: 'ARRIVALS' },
                    { key: 'DEPARTURES', label: 'DEPARTURES' },
                    { key: 'UNACKNOWLEDGED', label: 'UNACKNOWLEDGED' },
                    { key: 'ACKNOWLEDGED', label: 'ACKNOWLEDGED' },
                    { key: 'NEEDS_VERIFY', label: needsVerifyHistoryCount > 0 ? `NEEDS VERIFY (${needsVerifyHistoryCount})` : 'NEEDS VERIFY' },
                    { key: 'TODAY', label: 'TODAY' },
                  ] as { key: MonitorFilter; label: string }[]).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setFilter(item.key)}
                      aria-pressed={filter === item.key}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-mono font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        filter === item.key
                          ? item.key === 'NEEDS_VERIFY'
                            ? 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400'
                            : 'bg-amber-500 text-[var(--theme-on-warning)] border-amber-400'
                          : item.key === 'NEEDS_VERIFY' && needsVerifyHistoryCount > 0
                            ? 'bg-amber-500/10 border-amber-500/40 text-amber-500 hover:bg-amber-500/20'
                            : 'bg-[var(--theme-card-secondary)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--theme-border)]">
                  <div role="group" aria-label="Filter by change type" className="flex flex-wrap items-center gap-1">
                    {([
                      { key: 'ALL', label: 'All changes' },
                      { key: 'GATE', label: 'Gate only' },
                      { key: 'STAND', label: 'Stand only' },
                      { key: 'GATE_AND_STAND', label: 'Gate + Stand' },
                    ] as { key: ChangeKindFilter; label: string }[]).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setChangeKindFilter(item.key)}
                        aria-pressed={changeKindFilter === item.key}
                        className={`min-h-[30px] px-2 py-0.5 rounded-lg border text-[11px] font-mono font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                          changeKindFilter === item.key
                            ? 'bg-[var(--theme-selected)] text-[var(--theme-text)] border-amber-500/50'
                            : 'bg-[var(--theme-card)] border-[var(--theme-border)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text)] hover:bg-[var(--theme-hover)]'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <select
                    aria-label="Filter history by lifecycle"
                    value={lifecycleFilter}
                    onChange={(e) => setLifecycleFilter(e.target.value as LifecycleFilter)}
                    className="min-h-[34px] px-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] text-xs font-mono font-semibold text-[var(--theme-text)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  >
                    {LIFECYCLE_OPTIONS.map((state) => (
                      <option key={state} value={state}>
                        {state === 'ALL' ? 'All Lifecycles' : state}
                      </option>
                    ))}
                  </select>
                  <span
                    aria-label="Archived lifecycle count"
                    title="Archived records in the archive file"
                    className="inline-flex items-center min-h-[34px] px-2 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-card)] text-[11px] font-mono text-[var(--theme-text-secondary)] whitespace-nowrap"
                  >
                    Archived: <strong className="ml-1 text-[var(--theme-text)] tabular-nums">{summary?.lifecycleCounts?.ARCHIVED ?? 0}</strong>
                  </span>
                  <span className="ml-auto text-[11px] font-mono text-[var(--theme-text-secondary)] tabular-nums">
                    Showing {visibleEvents.length} of {historyEvents.length}
                  </span>
                </div>
              </div>

              {/* History list */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--theme-text-secondary)]">
                  <History className="w-4 h-4" aria-hidden="true" />
                  <span>
                    Change history ({visibleEvents.length})
                    {lifecycleFilter !== 'ALL' ? ` · ${lifecycleFilter}` : ''}
                    {lifecycleLoading ? ' · loading…' : ''}
                  </span>
                </div>
                <span className="hidden sm:inline text-[11px] text-[var(--theme-text-secondary)]">Latest first</span>
              </div>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:gap-4 xl:gap-5">
                <section aria-labelledby="gate-change-history-arrivals" className="min-w-0">
                  <div className="flex items-center gap-2 pb-2 border-b border-[var(--theme-border)]">
                    <PlaneLanding className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                    <h3 id="gate-change-history-arrivals" className="text-xs font-semibold text-[var(--theme-text)]">
                      Arrivals change history
                    </h3>
                    <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] tabular-nums">
                      {arrivalHistoryEvents.length}
                    </span>
                  </div>
                  {arrivalHistoryEvents.length === 0 ? (
                    <div className="mt-2.5 rounded-xl border border-dashed border-[var(--theme-border)] p-6 text-center text-xs text-[var(--theme-text-secondary)]">
                      No arrival changes match the current filters ({scopeLabel}).
                    </div>
                  ) : (
                    <div className="mt-2.5 space-y-2.5">
                      {arrivalHistoryEvents.map((event) => (
                        <EventCard
                          key={event.eventId}
                          event={event}
                          userId={userId}
                          acking={ackingId === event.eventId}
                          onAcknowledge={handleAcknowledge}
                        />
                      ))}
                    </div>
                  )}
                </section>
                <section aria-labelledby="gate-change-history-departures" className="min-w-0">
                  <div className="flex items-center gap-2 pb-2 border-b border-[var(--theme-border)]">
                    <PlaneTakeoff className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
                    <h3 id="gate-change-history-departures" className="text-xs font-semibold text-[var(--theme-text)]">
                      Departures change history
                    </h3>
                    <span className="text-[11px] font-mono text-[var(--theme-text-secondary)] tabular-nums">
                      {departureHistoryEvents.length}
                    </span>
                  </div>
                  {departureHistoryEvents.length === 0 ? (
                    <div className="mt-2.5 rounded-xl border border-dashed border-[var(--theme-border)] p-6 text-center text-xs text-[var(--theme-text-secondary)]">
                      No departure changes match the current filters ({scopeLabel}).
                    </div>
                  ) : (
                    <div className="mt-2.5 space-y-2.5">
                      {departureHistoryEvents.map((event) => (
                        <EventCard
                          key={event.eventId}
                          event={event}
                          userId={userId}
                          acking={ackingId === event.eventId}
                          onAcknowledge={handleAcknowledge}
                        />
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
