/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Add / Release Transfer dialog for the T-Desk Dispatch Board.
 * Add mode creates a manual Pending transfer. Release mode releases an Assigned trip by tripId.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { useActiveUserId } from '../../utils/userPreferencesStore';
import { createTrip, releaseTrip, useIttBusTrips } from '../../utils/ittBusTripStore';
import { useGlobalLiveFlights } from '../../utils/liveFlightsStore';
import { formatFlightNumber } from '../../utils/flightUtils';
import type { DxbRawFlight } from '../../types/flight';
import {
  findIttBusFlight,
  ittConnectingMinutes,
  ittFlightDestination,
  ittFlightGate,
  isFlydubaiFlight,
  type IttFlightDirection,
} from '../../utils/ittBusFlightLookup';
import { IttFlightDetailCard } from './IttFlightDetailCard';
import { activeTripsForBus, formatDuration, gstHmFromIso } from '../../utils/ittBusTrips';
import type { IttBusTrip } from '../../utils/ittBusTrips';

const genKey = () => `rk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const inputCls =
  'w-full border border-[var(--theme-border)] rounded-md px-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500';

const DISPATCH_DRAFT_KEY = 'itt_bus_dispatch_draft_v1';

interface DispatchDraft {
  busNumber: string;
  fromArea: string;
  toArea: string;
  inboundFlight: string;
  outboundFlight: string;
  destination: string;
  gate: string;
  firstClass: string;
  businessClass: string;
  premiumEconomy: string;
  economyClass: string;
}

const EMPTY_DRAFT: DispatchDraft = {
  busNumber: '',
  fromArea: 'A',
  toArea: 'C',
  inboundFlight: '',
  outboundFlight: '',
  destination: '',
  gate: '',
  firstClass: '',
  businessClass: '',
  premiumEconomy: '',
  economyClass: '',
};

/** Restore the last typed dispatch form so the operator does not type it again. */
function loadDispatchDraft(): DispatchDraft {
  try {
    const raw = localStorage.getItem(DISPATCH_DRAFT_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      const s = (v: unknown, fb = ''): string => (typeof v === 'string' ? v : fb);
      return {
        busNumber: s(p?.busNumber),
        fromArea: s(p?.fromArea, 'A') || 'A',
        toArea: s(p?.toArea, 'C') || 'C',
        inboundFlight: s(p?.inboundFlight),
        outboundFlight: s(p?.outboundFlight),
        destination: s(p?.destination),
        gate: s(p?.gate),
        firstClass: s(p?.firstClass),
        businessClass: s(p?.businessClass),
        premiumEconomy: s(p?.premiumEconomy),
        economyClass: s(p?.economyClass),
      };
    }
  } catch {
    // ignore storage errors or a bad draft
  }
  return { ...EMPTY_DRAFT };
}

interface FlightOption {
  label: string;
  place: string;
}

/** Unique flight numbers for the input datalist, filtered by direction. */
function buildFlightOptions(flights: DxbRawFlight[], direction: IttFlightDirection): FlightOption[] {
  const seen = new Set<string>();
  const out: FlightOption[] = [];
  for (const f of flights || []) {
    const isArrival = f.arrivalDepartureFlag === 'A' || f.aviation === 'arrival';
    if (direction === 'A' ? !isArrival : isArrival) continue;
    const label = formatFlightNumber(f.flightNumber);
    if (!label || label === '—' || seen.has(label)) continue;
    seen.add(label);
    const place = isArrival ? f.originName || f.origin_iata || '' : f.destinationName || f.destination_iata || '';
    out.push({ label, place });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

const cabinNum = (v: string): number =>
  v.trim() !== '' && Number.isFinite(Number(v)) ? Math.min(999, Math.max(0, Math.round(Number(v)))) : 0;

type T2Checks = {
  inbound: boolean;
  outbound: boolean;
  terminal: boolean;
  timing: boolean;
  pax: boolean;
  bus: boolean;
  auth: boolean;
};
const EMPTY_T2_CHECKS: T2Checks = {
  inbound: false,
  outbound: false,
  terminal: false,
  timing: false,
  pax: false,
  bus: false,
  auth: false,
};
const T2_CHECKS: { key: keyof T2Checks; label: string }[] = [
  { key: 'inbound', label: 'Inbound flight verified' },
  { key: 'outbound', label: 'Outbound FZ flight verified' },
  { key: 'terminal', label: 'Terminal 2 confirmed' },
  { key: 'timing', label: 'Departure timing verified' },
  { key: 'pax', label: 'Passenger count confirmed' },
  { key: 'bus', label: 'Bus number recorded' },
  { key: 'auth', label: 'Release authorized' },
];

function todayGstDate(): string {
  return new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
}

function buildDueAt(date: string, time: string): string {
  const hm = String(time || '').trim();
  const d = String(date || '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hm) || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const ms = Date.parse(`${d}T${hm}:00+04:00`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

export interface IttDeskTransferDialogProps {
  mode: 'add' | 'release';
  initial?: IttBusTrip;
  onClose: () => void;
  onDone: (message: string) => void;
}

export default function IttDeskTransferDialog({ mode, initial, onClose, onDone }: IttDeskTransferDialogProps) {
  const operatorId = (useActiveUserId() || '').trim();
  const liveFlights = useGlobalLiveFlights();
  const trips = useIttBusTrips();
  const isRelease = mode === 'release';

  const [seeded] = useState<DispatchDraft>(() => {
    if (isRelease && initial) {
      return {
        busNumber: initial.busNumber || '',
        fromArea: initial.fromArea || 'A',
        toArea: initial.toArea || 'C',
        inboundFlight: initial.inboundFlight || '',
        outboundFlight: initial.outboundFlight || '',
        destination: initial.destination || '',
        gate: initial.gate || '',
        firstClass: initial.firstClass ? String(initial.firstClass) : '',
        businessClass: initial.businessClass ? String(initial.businessClass) : '',
        premiumEconomy: initial.premiumEconomy ? String(initial.premiumEconomy) : '',
        economyClass: initial.economyClass ? String(initial.economyClass) : '',
      };
    }
    return loadDispatchDraft();
  });

  const [busNumber, setBusNumber] = useState(seeded.busNumber);
  const [fromArea, setFromArea] = useState(seeded.fromArea);
  const [toArea, setToArea] = useState(seeded.toArea);
  const [inboundFlight, setInboundFlight] = useState(seeded.inboundFlight);
  const [outboundFlight, setOutboundFlight] = useState(seeded.outboundFlight);
  const [destination, setDestination] = useState(seeded.destination);
  const [gate, setGate] = useState(seeded.gate);
  const [firstClass, setFirstClass] = useState(seeded.firstClass);
  const [businessClass, setBusinessClass] = useState(seeded.businessClass);
  const [premiumEconomy, setPremiumEconomy] = useState(seeded.premiumEconomy);
  const [economyClass, setEconomyClass] = useState(seeded.economyClass);
  const [dueDateGst, setDueDateGst] = useState(todayGstDate);
  const [dueTimeGst, setDueTimeGst] = useState('');
  const [pendingActive, setPendingActive] = useState<IttBusTrip | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [t2Checks, setT2Checks] = useState<T2Checks>(EMPTY_T2_CHECKS);

  // Remember the typed add form until the next add.
  useEffect(() => {
    if (isRelease) return;
    try {
      localStorage.setItem(
        DISPATCH_DRAFT_KEY,
        JSON.stringify({
          busNumber, fromArea, toArea, inboundFlight, outboundFlight, destination, gate,
          firstClass, businessClass, premiumEconomy, economyClass,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [isRelease, busNumber, fromArea, toArea, inboundFlight, outboundFlight, destination, gate, firstClass, businessClass, premiumEconomy, economyClass]);

  const fPax = cabinNum(firstClass);
  const jPax = cabinNum(businessClass);
  const wPax = cabinNum(premiumEconomy);
  const yPax = cabinNum(economyClass);
  const totalPax = fPax + jPax + wPax + yPax;

  const activeForBus = useMemo(() => activeTripsForBus(trips, busNumber), [trips, busNumber]);

  const inboundLookup = useMemo(
    () => findIttBusFlight(liveFlights, inboundFlight, 'A'),
    [liveFlights, inboundFlight],
  );
  const outboundLookup = useMemo(
    () => findIttBusFlight(liveFlights, outboundFlight, 'D'),
    [liveFlights, outboundFlight],
  );
  const connectingMins = useMemo(() => {
    if (inboundLookup.mismatch || outboundLookup.mismatch) return null;
    return ittConnectingMinutes(inboundLookup.flight, outboundLookup.flight);
  }, [inboundLookup, outboundLookup]);
  const inboundOptions = useMemo(() => buildFlightOptions(liveFlights, 'A'), [liveFlights]);
  const outboundOptions = useMemo(() => buildFlightOptions(liveFlights, 'D'), [liveFlights]);

  // Terminal 2 transfer guard. Flydubai only; live flight details must agree.
  const isT2Route = fromArea === 'T2' || toArea === 'T2';
  const t2Flight = outboundLookup.mismatch ? null : outboundLookup.flight;
  const outboundIsFz = isFlydubaiFlight(outboundFlight);
  const t2Terminal = String(t2Flight?.aircraftTerminal || '').trim();
  const t2TerminalOk = t2Terminal === '' || t2Terminal === '2' || t2Terminal.toUpperCase() === 'T2';
  const t2FlightIssue = isT2Route && (!outboundFlight.trim() || !outboundIsFz || !t2Flight || !t2TerminalOk);
  const t2IssueText = !outboundFlight.trim()
    ? 'Enter the outbound FZ flight.'
    : !outboundIsFz
      ? 'The outbound flight is not an FZ (flydubai) flight.'
      : !t2Flight
        ? 'The outbound flight is not in the live departures feed.'
        : !t2TerminalOk
          ? 'The live flight terminal is not Terminal 2.'
          : '';
  const t2GuardOk = isT2Route && !t2FlightIssue;
  const t2ChecksAll = T2_CHECKS.every((c) => t2Checks[c.key]);

  useEffect(() => {
    if (!isT2Route) setT2Checks(EMPTY_T2_CHECKS);
  }, [isT2Route]);

  // Pre-fill Dest and Gate from the matched outbound flight. Manual edits win;
  // a value that was auto-filled follows the flight when the flight changes.
  const autoDestRef = useRef('');
  const autoGateRef = useRef('');
  useEffect(() => {
    const f = outboundLookup.mismatch ? null : outboundLookup.flight;
    if (!f) {
      if (!outboundFlight.trim()) {
        setDestination((prev) => (prev === autoDestRef.current ? '' : prev));
        setGate((prev) => (prev === autoGateRef.current ? '' : prev));
        autoDestRef.current = '';
        autoGateRef.current = '';
      }
      return;
    }
    const dest = ittFlightDestination(f);
    if (dest) {
      setDestination((prev) => {
        if (!prev.trim() || prev === autoDestRef.current) {
          autoDestRef.current = dest;
          return dest;
        }
        return prev;
      });
    }
    const g = ittFlightGate(f);
    if (g) {
      setGate((prev) => {
        if (!prev.trim() || prev === autoGateRef.current) {
          autoGateRef.current = g;
          return g;
        }
        return prev;
      });
    }
  }, [outboundLookup, outboundFlight]);

  const handleFromAreaChange = (v: string) => {
    setFromArea(v);
    // Keep a different destination (including Terminal 2); change it only when it would equal From.
    if (toArea === v) setToArea(v === 'A' ? 'C' : 'A');
  };

  const handleSubmit = useCallback(
    async (force = false) => {
      setMsg('');
      if (fromArea === toArea) {
        setMsg('From and To must be different areas.');
        return;
      }
      if (!isRelease) {
        setSaving(true);
        const res = await createTrip(operatorId, {
          source: 'manual',
          busNumber: busNumber.trim(),
          fromArea,
          toArea,
          inboundFlight: inboundFlight.trim(),
          outboundFlight: outboundFlight.trim(),
          destination: destination.trim(),
          gate: gate.trim(),
          firstClass: fPax,
          businessClass: jPax,
          premiumEconomy: wPax,
          economyClass: yPax,
          dueAt: buildDueAt(dueDateGst, dueTimeGst),
          force,
          idempotencyKey: genKey(),
        });
        setSaving(false);
        if (res.busActive) {
          setPendingActive(res.activeTrip || null);
          setMsg('Bus already has an active movement.');
          return;
        }
        if (!res.ok) {
          setMsg(res.error || 'Could not add the transfer.');
          return;
        }
        const added = `Transfer added as ${res.trip?.tripId || ''}.`;
        setMsg(added);
        onDone(added);
        // A new bus for the same flights: keep route, flights, destination and gate.
        setBusNumber('');
        setFirstClass('');
        setBusinessClass('');
        setPremiumEconomy('');
        setEconomyClass('');
        autoDestRef.current = '';
        autoGateRef.current = '';
        return;
      }

      if (!initial) {
        setMsg('No trip selected.');
        return;
      }
      if (!busNumber.trim()) {
        setMsg('Bus number is required.');
        return;
      }
      if (isT2Route) {
        if (t2FlightIssue) {
          setMsg('FLIGHT DETAILS REQUIRE VERIFICATION');
          return;
        }
        if (!t2ChecksAll) {
          setMsg('Complete all T2 verification checks before release.');
          return;
        }
        if (!inboundFlight.trim()) {
          setMsg('Inbound flight is required for a Terminal 2 transfer.');
          return;
        }
      }
      if (activeForBus.length > 0 && !force) {
        setPendingActive(activeForBus[0]);
        return;
      }
      setPendingActive(null);
      setSaving(true);
      const res = await releaseTrip(operatorId, {
        tripId: initial.tripId,
        recordVersion: initial.recordVersion,
        busNumber: busNumber.trim(),
        fromArea,
        toArea,
        inboundFlight: inboundFlight.trim(),
        outboundFlight: outboundFlight.trim(),
        destination: destination.trim(),
        gate: gate.trim(),
        passengerCount: totalPax,
        firstClass: fPax,
        businessClass: jPax,
        premiumEconomy: wPax,
        economyClass: yPax,
        ...(isT2Route ? { t2Verified: true } : {}),
        operationalDate: '',
        linkedConnectionIds: [],
        force,
        idempotencyKey: genKey(),
      });
      setSaving(false);
      if (res.busActive) {
        setPendingActive(res.activeTrip || null);
        setMsg('Bus already has an active movement.');
        return;
      }
      if (res.alreadyReleased) {
        setMsg('This transfer was already released.');
        return;
      }
      if (res.notAssigned) {
        setMsg('This transfer is not ready for release.');
        return;
      }
      if (res.conflict) {
        setMsg('Trip changed. Reload and try again.');
        return;
      }
      if (!res.ok) {
        setMsg(res.error || 'Release failed.');
        return;
      }
      onDone(`Released ${res.trip?.tripId || initial.tripId}.`);
    },
    [operatorId, isRelease, initial, busNumber, fromArea, toArea, inboundFlight, outboundFlight, destination, gate, totalPax, fPax, jPax, wPax, yPax, activeForBus, isT2Route, t2FlightIssue, t2ChecksAll, dueDateGst, dueTimeGst, onDone],
  );

  const confirmForce = useCallback(() => {
    setPendingActive(null);
    void handleSubmit(true);
  }, [handleSubmit]);

  const title = isRelease ? `Release Bus ${initial?.tripId || ''}` : 'Add Transfer';
  const submitLabel = isRelease ? 'Release Bus' : 'Add Transfer';

  return (
    <div className="fixed inset-0 z-[1000] bg-black/40 flex items-center justify-center p-2" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-4 w-full max-w-[820px] max-h-[92vh] overflow-y-auto text-xs text-[var(--theme-text)] flex flex-col gap-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold tracking-wide">{title}</h2>
          <div className="flex items-center gap-2">
            {isRelease && initial && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg)] whitespace-nowrap">
                Due {gstHmFromIso(initial.dueAt || '') || '—'} GST
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-0.5 rounded-md border border-[var(--theme-border)] text-[11px] hover:bg-[var(--theme-hover)]"
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 min-w-[120px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Bus Number</span>
            <input value={busNumber} onChange={(e) => { setBusNumber(e.target.value); setPendingActive(null); }} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 min-w-[110px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">From</span>
            <select value={fromArea} onChange={(e) => handleFromAreaChange(e.target.value)} className={inputCls}>
              <option value="A">Alpha</option>
              <option value="C">Charlie</option>
              <option value="T2">Terminal 2</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 min-w-[110px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">To</span>
            <select value={toArea} onChange={(e) => setToArea(e.target.value)} className={inputCls}>
              <option value="A">Alpha</option>
              <option value="C">Charlie</option>
              <option value="T2">Terminal 2</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 min-w-[130px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Inbound (Arrival)</span>
            <input
              value={inboundFlight}
              onChange={(e) => setInboundFlight(e.target.value)}
              list="itt-inbound-flights"
              autoComplete="off"
              placeholder="e.g. EK 150"
              className={inputCls}
            />
          </label>
          <label className="flex flex-col gap-1 min-w-[130px] flex-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Outbound (Departure)</span>
            <input
              value={outboundFlight}
              onChange={(e) => setOutboundFlight(e.target.value)}
              list="itt-outbound-flights"
              autoComplete="off"
              placeholder="e.g. EK 583"
              className={inputCls}
            />
          </label>
          <datalist id="itt-inbound-flights">
            {inboundOptions.map((o) => (
              <option key={o.label} value={o.label}>
                {o.place}
              </option>
            ))}
          </datalist>
          <datalist id="itt-outbound-flights">
            {outboundOptions.map((o) => (
              <option key={o.label} value={o.label}>
                {o.place}
              </option>
            ))}
          </datalist>
          <div className="flex flex-col gap-1 min-w-[170px] flex-[1.3]">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Dest / Gate</span>
            <div className="flex gap-1">
              <input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Dest" className={inputCls} />
              <input value={gate} onChange={(e) => setGate(e.target.value)} placeholder="Gate" className={inputCls} />
            </div>
          </div>
          {!isRelease && (
            <>
              <label className="flex flex-col gap-1 min-w-[120px]">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Due date (GST)</span>
                <input type="date" aria-label="Due date (GST)" value={dueDateGst} onChange={(e) => setDueDateGst(e.target.value)} className={inputCls} />
              </label>
              <label className="flex flex-col gap-1 min-w-[100px]">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Due time (GST)</span>
                <input type="time" aria-label="Due time (GST)" value={dueTimeGst} onChange={(e) => setDueTimeGst(e.target.value)} className={inputCls} />
              </label>
            </>
          )}
        </div>

        {/* Passenger counts by cabin. Total is the sum of F + J + W + Y. */}
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 min-w-[64px] flex-1" title="First class">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">F</span>
            <input type="number" min={0} max={999} step={1} aria-label="First class (F)" value={firstClass} onChange={(e) => setFirstClass(e.target.value)} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 min-w-[64px] flex-1" title="Business class">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">J</span>
            <input type="number" min={0} max={999} step={1} aria-label="Business class (J)" value={businessClass} onChange={(e) => setBusinessClass(e.target.value)} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 min-w-[64px] flex-1" title="Premium economy">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">W</span>
            <input type="number" min={0} max={999} step={1} aria-label="Premium economy (W)" value={premiumEconomy} onChange={(e) => setPremiumEconomy(e.target.value)} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 min-w-[64px] flex-1" title="Economy">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Y</span>
            <input type="number" min={0} max={999} step={1} aria-label="Economy (Y)" value={economyClass} onChange={(e) => setEconomyClass(e.target.value)} className={inputCls} />
          </label>
          <label className="flex flex-col gap-1 min-w-[96px] flex-1" title="Total passengers (F + J + W + Y)">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Total PAX</span>
            <input readOnly aria-label="Total PAX" value={String(totalPax)} className={`${inputCls} font-semibold`} />
          </label>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={saving || (isRelease && isT2Route && (!t2GuardOk || !t2ChecksAll))}
            className="h-[30px] px-4 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            {submitLabel}
          </button>
        </div>

        {/* Full live-flight details for the typed inbound (arrival) and outbound (departure) numbers */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          <IttFlightDetailCard kind="inbound" query={inboundFlight} lookup={inboundLookup} />
          <IttFlightDetailCard kind="outbound" query={outboundFlight} lookup={outboundLookup} />
        </div>

        {/* Connecting time between the inbound arrival and the outbound departure */}
        {connectingMins !== null && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg)] px-2.5 py-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">
              Connecting time
            </span>
            <span
              className={`text-[11px] font-bold ${
                connectingMins < 0 ? 'text-rose-600 dark:text-rose-300' : 'text-[var(--theme-text)]'
              }`}
            >
              {connectingMins < 0
                ? `Outbound departs ${formatDuration(-connectingMins)} before inbound arrives`
                : formatDuration(connectingMins)}
            </span>
          </div>
        )}

        {isT2Route && (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide">T2 Transfer Verification</span>
              <span className="text-[11px] text-[var(--theme-text-secondary)]">
                Flydubai (FZ) passengers to Terminal 2 need all seven checks.
              </span>
            </div>
            {t2FlightIssue && (
              <div className="mt-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1">
                FLIGHT DETAILS REQUIRE VERIFICATION
                <div className="font-normal mt-0.5">{t2IssueText}</div>
              </div>
            )}
            {t2GuardOk && t2Flight && (
              <div className="mt-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Outbound</div>
                  <div className="font-semibold">{formatFlightNumber(t2Flight.flightNumber)}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">STD / ETD</div>
                  <div className="font-semibold">
                    {gstHmFromIso(t2Flight.scheduledoffblockTime || '') || '-'} / {gstHmFromIso(t2Flight.estimatedOffBlockTime || '') || '-'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Terminal</div>
                  <div className="font-semibold">{t2Terminal ? `T${t2Terminal}` : 'Not in feed'}</div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Gate</div>
                  <div className="font-semibold">{ittFlightGate(t2Flight) || '-'}</div>
                </div>
              </div>
            )}
            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {T2_CHECKS.map((c) => (
                <label key={c.key} className="inline-flex items-center gap-2 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={t2Checks[c.key]}
                    onChange={(e) => setT2Checks((prev) => ({ ...prev, [c.key]: e.target.checked }))}
                    className="accent-blue-600 w-3.5 h-3.5"
                  />
                  {c.label}
                </label>
              ))}
            </div>
          </div>
        )}

        {(pendingActive || msg) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {pendingActive && (
              <div className="flex-1 min-w-[240px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1">
                Bus {pendingActive.busNumber} already has an active movement. Trip {pendingActive.tripId}, route{' '}
                {pendingActive.route}{pendingActive.releaseTimestamp ? `, released ${gstHmFromIso(pendingActive.releaseTimestamp)}` : ''}.
                <button type="button" onClick={confirmForce} className="ml-2 underline font-semibold">Confirm override release</button>
                <button type="button" onClick={() => setPendingActive(null)} className="ml-2 underline">Cancel</button>
              </div>
            )}
            {msg && <span className="text-[var(--theme-text-secondary)]">{msg}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
