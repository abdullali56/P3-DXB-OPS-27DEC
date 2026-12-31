/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Trip detail dialog for the T-Desk Dispatch Board.
 * Handover, exceptions, Teams copy texts and flight cards for one trip.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useActiveUserId } from '../../utils/userPreferencesStore';
import { addTripException, confirmHandover } from '../../utils/ittBusTripStore';
import { useGlobalLiveFlights } from '../../utils/liveFlightsStore';
import { findIttBusFlight } from '../../utils/ittBusFlightLookup';
import { IttFlightDetailCard } from './IttFlightDetailCard';
import {
  gstHmFromIso,
  routeLabel,
  tripCabinBreakdown,
  cabinLabel,
} from '../../utils/ittBusTrips';
import type { IttBusTrip } from '../../utils/ittBusTrips';
import { buildIttBusTeamsUpdate, buildIttT2Update, copyIttBusTeamsText } from '../../utils/ittBusTeamsMessage';
import { IttBusStatusChip } from './IttBusStatusChip';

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

export interface IttDeskTripDetailDialogProps {
  trip: IttBusTrip;
  onClose: () => void;
  onArrive: (trip: IttBusTrip) => void;
  onRefresh?: () => void;
}

export default function IttDeskTripDetailDialog({ trip, onClose, onArrive, onRefresh }: IttDeskTripDetailDialogProps) {
  const operatorId = (useActiveUserId() || '').trim();
  const liveFlights = useGlobalLiveFlights();
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [detailMsg, setDetailMsg] = useState('');
  const [detailError, setDetailError] = useState('');
  const [exceptionCode, setExceptionCode] = useState('BUS_DELAYED');
  const [exceptionNote, setExceptionNote] = useState('');
  const [copiedTripId, setCopiedTripId] = useState('');
  const [copyFailedTripId, setCopyFailedTripId] = useState('');
  const [copyFailedText, setCopyFailedText] = useState('');

  useEffect(() => {
    setDetailMsg('');
    setDetailError('');
    setExceptionNote('');
    setCopyFailedText('');
  }, [trip.tripId]);

  const cabins = useMemo(() => tripCabinBreakdown(trip), [trip]);
  const route = `${routeLabel(trip.fromArea)} → ${routeLabel(trip.toArea)}`;

  const inboundLookup = useMemo(
    () => findIttBusFlight(liveFlights, trip.inboundFlight || '', 'A'),
    [liveFlights, trip.inboundFlight],
  );
  const outboundLookup = useMemo(
    () => findIttBusFlight(liveFlights, trip.outboundFlight || '', 'D'),
    [liveFlights, trip.outboundFlight],
  );

  const handleCopy = useCallback(
    async (kind: 'default' | 't2' = 'default') => {
      const text = kind === 't2' ? buildIttT2Update(trip) : buildIttBusTeamsUpdate(trip);
      const ok = await copyIttBusTeamsText(text);
      setCopiedTripId(ok ? trip.tripId : '');
      setCopyFailedTripId(ok ? '' : trip.tripId);
      setCopyFailedText(ok ? '' : text);
      if (ok) window.setTimeout(() => setCopiedTripId((cur) => (cur === trip.tripId ? '' : cur)), 2000);
    },
    [trip],
  );

  const handleConfirmHandover = useCallback(async () => {
    if (handoverBusy) return;
    setHandoverBusy(true);
    setDetailError('');
    setDetailMsg('');
    const res = await confirmHandover(operatorId, trip.tripId, trip.recordVersion);
    setHandoverBusy(false);
    if (!res.ok) {
      setDetailError(res.error || 'Could not confirm the handover.');
      return;
    }
    setDetailMsg('Handover confirmed.');
    onRefresh?.();
  }, [operatorId, trip, handoverBusy, onRefresh]);

  const handleRecordException = useCallback(async () => {
    setDetailError('');
    setDetailMsg('');
    const res = await addTripException(operatorId, trip.tripId, exceptionCode, exceptionNote.trim(), trip.recordVersion);
    if (!res.ok) {
      setDetailError(res.error || 'Could not record the exception.');
      return;
    }
    setExceptionNote('');
    setDetailMsg('Exception recorded.');
    onRefresh?.();
  }, [operatorId, trip, exceptionCode, exceptionNote, onRefresh]);

  return (
    <div className="fixed inset-0 z-[1000] bg-black/40 flex items-center justify-center p-2" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Trip ${trip.tripId}`}
        className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-3 w-full max-w-[520px] max-h-[92vh] overflow-y-auto text-xs text-[var(--theme-text)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-blue-600 dark:text-blue-400">{trip.tripId}</span>
          <div className="flex items-center gap-1.5">
            <IttBusStatusChip status={trip.status} />
            <button
              type="button"
              onClick={onClose}
              className="px-2 py-0.5 rounded-md border border-[var(--theme-border)] text-[11px] hover:bg-[var(--theme-hover)]"
            >
              Close
            </button>
          </div>
        </div>
        <div className="mt-1 font-bold text-[13px]">
          Bus {trip.busNumber} · {route}
        </div>
        <div className="h-px bg-[var(--theme-border)] my-2.5" />
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Inbound / Outbound</div>
            <div className="font-semibold">{trip.inboundFlight || '—'} / {trip.outboundFlight || '—'}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Dest / Gate</div>
            <div className="font-semibold">{trip.destination || '—'} · Gate {trip.gate || '—'}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Released</div>
            <div className="font-semibold">{gstHmFromIso(trip.releaseTimestamp) || '—'} GST</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Arrival</div>
            <div className="font-semibold">
              {trip.status === 'Arrived' && trip.arrivalTimestamp ? gstHmFromIso(trip.arrivalTimestamp) : 'Pending'}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Passengers</div>
            <div className="font-semibold">
              {trip.passengerCount} Pax{cabins ? ` · ${cabinLabel(cabins)}` : ''}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Released By</div>
            <div className="font-semibold">{trip.releasedBy || '-'}</div>
          </div>
          {trip.status === 'Arrived' && (
            <>
              <div>
                <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Received By</div>
                <div className="font-semibold">{trip.receivedBy || '-'}</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Escorted By</div>
                <div className="font-semibold">{trip.escortedBy || '-'}</div>
              </div>
              <div className="col-span-2">
                <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Note</div>
                <div className="font-semibold break-words">{trip.arrivalNote || '-'}</div>
              </div>
            </>
          )}
        </div>
        {trip.status === 'Arrived' && trip.handoverStatus === 'Confirmed' && (
          <div className="mt-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            Handover: Confirmed by {trip.handedOverBy || '-'} at {gstHmFromIso(trip.handedOverAt || '') || '-'}
          </div>
        )}
        {trip.status === 'Arrived' && trip.handoverStatus !== 'Confirmed' && (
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
        {trip.exceptions && trip.exceptions.length > 0 && (
          <div className="mt-2.5">
            <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)]">Exceptions</div>
            {trip.exceptions.map((ex, i) => (
              <div key={`${ex.code}-${i}`} className="text-[11px] font-medium break-words">
                {exceptionLabel(ex.code)} · {ex.note || '-'} · {ex.operator || '-'} · {gstHmFromIso(ex.at) || '-'}
              </div>
            ))}
          </div>
        )}
        {trip.status !== 'Cancelled' && (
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
          <div className="mt-2 text-[11px] font-medium text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md px-2 py-1">
            {detailError}
          </div>
        )}
        {detailMsg && (
          <div className="mt-2 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-md px-2 py-1">
            {detailMsg}
          </div>
        )}
        {trip.status === 'In Transit' && (
          <button
            type="button"
            onClick={() => onArrive(trip)}
            className="mt-3 w-full py-2 rounded-md bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
          >
            Confirm Arrival for Selected Trip
          </button>
        )}
        <button
          type="button"
          onClick={() => handleCopy('default')}
          className="mt-2 w-full py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
        >
          Copy Teams Update
        </button>
        <div className="mt-2 flex flex-col gap-1.5">
          {trip.fromArea === 'A' && (
            <button
              type="button"
              onClick={() => handleCopy('default')}
              className="w-full py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
            >
              Copy Alpha Update
            </button>
          )}
          {trip.fromArea === 'C' && (
            <button
              type="button"
              onClick={() => handleCopy('default')}
              className="w-full py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
            >
              Copy Echo Update
            </button>
          )}
          {(trip.fromArea === 'T2' || trip.toArea === 'T2') && (
            <button
              type="button"
              onClick={() => handleCopy('t2')}
              className="w-full py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-semibold hover:bg-[var(--theme-hover)]"
            >
              Copy T2 Update
            </button>
          )}
        </div>
        {copiedTripId === trip.tripId && (
          <div className="mt-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Copied</div>
        )}
        {copyFailedTripId === trip.tripId && (
          <>
            <div className="mt-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">Copy failed - select and copy manually</div>
            <textarea
              readOnly
              aria-label="Teams update text"
              rows={8}
              value={copyFailedText || buildIttBusTeamsUpdate(trip)}
              className="mt-1.5 w-full border border-[var(--theme-border)] rounded-md p-2 text-[11px] bg-[var(--theme-bg)] text-[var(--theme-text)] font-mono"
            />
          </>
        )}
        {(trip.inboundFlight || trip.outboundFlight) && (
          <div className="mt-2.5 grid grid-cols-1 gap-2">
            {trip.inboundFlight && (
              <IttFlightDetailCard kind="inbound" query={trip.inboundFlight} lookup={inboundLookup} compact />
            )}
            {trip.outboundFlight && (
              <IttFlightDetailCard kind="outbound" query={trip.outboundFlight} lookup={outboundLookup} compact />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
