/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Assign Bus dialog for the T-Desk Dispatch Board.
 * Manual Pending cards use assignTrip; Action Plan Pending cards save with createTrip.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { useActiveUserId } from '../../utils/userPreferencesStore';
import { assignTrip, createTrip, IttBusTripStore, useIttBusTrips } from '../../utils/ittBusTripStore';
import { activeTripsForBus, gstHmFromIso } from '../../utils/ittBusTrips';
import { compactFlights, type IttTransferCard } from '../../utils/ittTransferBoard';

const genKey = () => `rk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const inputCls =
  'w-full border border-[var(--theme-border)] rounded-md px-2 py-1.5 text-xs bg-[var(--theme-bg)] text-[var(--theme-text)] focus:outline-none focus:border-blue-500';

export interface IttDeskAssignBusDialogProps {
  card: IttTransferCard;
  onClose: () => void;
  onDone: (message: string) => void;
}

export default function IttDeskAssignBusDialog({ card, onClose, onDone }: IttDeskAssignBusDialogProps) {
  const operatorId = (useActiveUserId() || '').trim();
  const trips = useIttBusTrips();
  const [busNumber, setBusNumber] = useState('');
  const [error, setError] = useState('');
  const [pendingActive, setPendingActive] = useState<{ busNumber: string; tripId: string; route: string; releaseTimestamp: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const idemRef = useRef<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const activeForBus = useMemo(() => activeTripsForBus(trips, busNumber), [trips, busNumber]);

  const confirm = useCallback(
    async (force = false) => {
      const bus = busNumber.trim();
      setError('');
      if (!bus) {
        setError('Bus number is required.');
        return;
      }
      if (!force && activeForBus.length > 0) {
        const a = activeForBus[0];
        setPendingActive({ busNumber: a.busNumber, tripId: a.tripId, route: a.route, releaseTimestamp: a.releaseTimestamp });
        setError('Bus already has an active movement.');
        return;
      }
      setPendingActive(null);
      setBusy(true);
      if (!idemRef.current) idemRef.current = genKey();
      const res = card.source === 'action-plan'
        ? await createTrip(operatorId, {
            source: 'action-plan',
            sourceKey: card.sourceKey,
            busNumber: bus,
            fromArea: card.fromArea,
            toArea: card.toArea,
            inboundFlight: card.inboundFlight,
            outboundFlight: card.outboundFlight,
            destination: card.city === '—' ? '' : card.city,
            gate: card.gate,
            inboundGate: card.inboundGate,
            firstClass: card.cabins?.firstClass ?? 0,
            businessClass: card.cabins?.businessClass ?? 0,
            premiumEconomy: card.cabins?.premiumEconomy ?? 0,
            economyClass: card.cabins?.economyClass ?? 0,
            dueAt: card.dueAt,
            force,
            idempotencyKey: idemRef.current,
          })
        : await assignTrip(operatorId, card.tripId, bus, card.recordVersion, force);
      setBusy(false);
      if (res.sourceExists) {
        const existingTripId = res.existingTrip?.tripId || '';
        setError(
          existingTripId
            ? `This transfer already exists as ${existingTripId}. Open it from the board.`
            : 'This transfer already exists. Open it from the board.'
        );
        // Refresh so the Pending Bus card clears and the saved trip shows on the board.
        await IttBusTripStore.refreshFromServer();
        return;
      }
      if (res.busActive) {
        const a = res.activeTrip;
        if (a) setPendingActive({ busNumber: a.busNumber, tripId: a.tripId, route: a.route, releaseTimestamp: a.releaseTimestamp });
        setError('Bus already has an active movement.');
        return;
      }
      if (res.notPending) {
        setError('This transfer is no longer Pending.');
        return;
      }
      if (res.conflict) {
        setError('Trip changed. Reload and try again.');
        return;
      }
      if (!res.ok) {
        setError(res.error || 'Could not assign the bus.');
        return;
      }
      idemRef.current = '';
      onDone(`Bus ${bus} assigned to ${card.city}.`);
    },
    [operatorId, card, busNumber, activeForBus, onDone],
  );

  return (
    <div className="fixed inset-0 z-[1000] bg-black/40 flex items-center justify-center p-2" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Assign Bus"
        className="bg-[var(--theme-card)] border border-[var(--theme-border)] rounded-lg p-4 w-full max-w-[440px] text-xs text-[var(--theme-text)] flex flex-col gap-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold tracking-wide">Assign Bus</h2>
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-0.5 rounded-md border border-[var(--theme-border)] text-[11px] hover:bg-[var(--theme-hover)]"
          >
            Close
          </button>
        </div>

        <div className="rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg)] p-2 text-[11px] flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold">{card.city}</span>
            <span className="text-[var(--theme-text-secondary)] whitespace-nowrap">Due {card.dueLabel}</span>
          </div>
          <div className="tabular-nums font-medium">{compactFlights(card.inboundFlight, card.outboundFlight) || '—'}</div>
          <div className="flex items-center justify-between gap-2">
            <span className="break-words min-w-0">
              {card.inboundGate ? `${card.inboundGate} → ` : ''}
              {card.gate || '—'}
            </span>
            <span className="text-[var(--theme-text-secondary)] whitespace-nowrap">
              {card.paxShort} · {card.fromArea} → {card.toArea}
            </span>
          </div>
        </div>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">Bus Number</span>
          <input
            ref={inputRef}
            autoFocus
            value={busNumber}
            onChange={(e) => { setBusNumber(e.target.value); setPendingActive(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') void confirm(false); }}
            className={inputCls}
          />
        </label>

        {pendingActive && (
          <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-2 py-1.5">
            <div>
              Bus {pendingActive.busNumber} already has an active movement. Trip {pendingActive.tripId}, route {pendingActive.route}
              {pendingActive.releaseTimestamp ? `, released ${gstHmFromIso(pendingActive.releaseTimestamp)}` : ''}.
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirm(true)}
              className="mt-1 px-2 py-0.5 rounded-md border border-amber-500/50 text-[11px] font-semibold hover:bg-[var(--theme-hover)] disabled:opacity-50"
            >
              Confirm override release
            </button>
          </div>
        )}

        {error && !pendingActive && <div className="text-[11px] text-rose-700 dark:text-rose-300">{error}</div>}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md border border-[var(--theme-border)] text-[11px] font-medium hover:bg-[var(--theme-hover)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void confirm(false)}
            className="px-3 py-1.5 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
          >
            Assign Bus
          </button>
        </div>
      </div>
    </div>
  );
}
