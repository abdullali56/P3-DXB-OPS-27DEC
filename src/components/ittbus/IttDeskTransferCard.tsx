/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * One transfer card on the T-Desk Dispatch Board.
 */
import type { KeyboardEvent } from 'react';
import { compactFlights, type IttTransferCard } from '../../utils/ittTransferBoard';

export interface IttDeskTransferCardProps {
  card: IttTransferCard;
  onOpen: (card: IttTransferCard) => void;
  onNext: (card: IttTransferCard) => void;
  onAssign: (card: IttTransferCard) => void;
}

export default function IttDeskTransferCard({ card, onOpen, onNext, onAssign }: IttDeskTransferCardProps) {
  const overdue = card.stage === 'overdue';
  const flights = compactFlights(card.inboundFlight, card.outboundFlight);

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(card);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(card)}
      onKeyDown={handleKeyDown}
      aria-label={`${card.city} ${flights}`}
      className={`border rounded-lg bg-[var(--theme-card)] p-2.5 cursor-pointer text-[var(--theme-text)] hover:bg-[var(--theme-hover)] focus:outline-none focus:border-blue-500 ${
        overdue ? 'border-rose-500/40' : 'border-[var(--theme-border)]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-base font-bold leading-tight break-words min-w-0">{card.city}</span>
        {card.stage === 'pending' ? (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onAssign(card); }}
            className="shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30 hover:bg-blue-500/25 whitespace-nowrap"
          >
            Assign Bus
          </button>
        ) : (
          <span className="shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold border bg-[var(--theme-bg)] text-[var(--theme-text)] border-[var(--theme-border)] whitespace-nowrap">
            Bus {card.busNumber || '—'}
          </span>
        )}
      </div>

      <div className="mt-1 text-[11px] font-medium tabular-nums break-words min-w-0">{flights || '—'}</div>

      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="break-words min-w-0">
          {card.inboundGate ? `${card.inboundGate} → ` : ''}
          {card.gate || '—'}
        </span>
        <span className="text-[var(--theme-text-secondary)] whitespace-nowrap tabular-nums">{card.dueLabel}</span>
      </div>

      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px]">
        <span className="text-[var(--theme-text-secondary)] break-words min-w-0">
          {card.paxShort} ·{' '}
          <span className={overdue ? 'text-rose-700 dark:text-rose-300 font-semibold' : undefined}>{card.statusLine}</span>
        </span>
        {card.stage !== 'closed' && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onNext(card); }}
            className="shrink-0 px-2 py-0.5 rounded-md border border-[var(--theme-border)] text-[10px] font-semibold hover:bg-[var(--theme-hover)] whitespace-nowrap"
          >
            Next →
          </button>
        )}
      </div>
    </div>
  );
}
