/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shows the full live-flight details for a flight number typed into the
 * ITT Bus screen (inbound arrival or outbound departure).
 */
import React from 'react';
import { AlertTriangle, PlaneLanding, PlaneTakeoff } from 'lucide-react';
import {
  getIttFlightDetails,
  type IttFlightLookupResult,
} from '../../utils/ittBusFlightLookup';

interface IttFlightDetailCardProps {
  kind: 'inbound' | 'outbound';
  query: string;
  lookup: IttFlightLookupResult;
  compact?: boolean;
}

export const IttFlightDetailCard: React.FC<IttFlightDetailCardProps> = ({
  kind,
  query,
  lookup,
  compact = false,
}) => {
  const isInbound = kind === 'inbound';
  const Icon = isInbound ? PlaneLanding : PlaneTakeoff;
  const title = isInbound ? 'Inbound · Arrival flight' : 'Outbound · Departure flight';
  const example = isInbound ? 'EK 150' : 'EK 583';
  const flight = lookup.flight;
  const details = flight ? getIttFlightDetails(flight) : null;

  return (
    <div
      className={`rounded-md border border-[var(--theme-border)] bg-[var(--theme-bg)] ${
        compact ? 'p-2' : 'p-2.5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--theme-text-secondary)]">
          <Icon className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-blue-600`} />
          {title}
        </span>
        {details && (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border whitespace-nowrap ${
              details.directionLabel === 'Arrival'
                ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30'
                : 'bg-sky-500/15 text-sky-700 border-sky-500/30'
            }`}
          >
            {details.directionLabel}
          </span>
        )}
      </div>

      {details && flight ? (
        <div
          key={flight.aodbUniqueField || details.flightLabel}
          className="mt-1.5 animate-in fade-in slide-in-from-top-2 duration-150"
        >
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className={`font-bold ${compact ? 'text-xs' : 'text-sm'}`}>
              {details.flightLabel}
            </span>
            <span className="text-[11px] text-[var(--theme-text-secondary)]">
              {details.airline}
            </span>
          </div>

          {lookup.mismatch && (
            <div className="mt-1.5 flex items-start gap-1.5 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-700">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                {details.flightLabel} is {isInbound ? 'a departure' : 'an arrival'} flight. Use the{' '}
                {isInbound ? 'Outbound' : 'Inbound'} field for this flight.
              </span>
            </div>
          )}

          <div
            className={`mt-1.5 grid ${
              compact ? 'grid-cols-2 gap-x-3 gap-y-1.5' : 'grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2'
            }`}
          >
            {details.fields.map((field) => (
              <div key={field.label} className="min-w-0">
                <div className="text-[10px] uppercase tracking-wide text-[var(--theme-text-secondary)] truncate">
                  {field.label}
                </div>
                <div className="text-[11px] font-semibold break-words">{field.value}</div>
              </div>
            ))}
          </div>
        </div>
      ) : query.trim() ? (
        <div className="mt-1.5 text-[11px] text-amber-700">
          No {isInbound ? 'arrival' : 'departure'} flight found for &ldquo;{query.trim()}&rdquo;.
          Check the flight number.
        </div>
      ) : (
        <div className={`mt-1.5 text-[11px] text-[var(--theme-text-secondary)] ${compact ? '' : 'leading-snug'}`}>
          {compact
            ? 'No flight number on this trip.'
            : `Type an ${isInbound ? 'arrival' : 'departure'} flight number (for example ${example}) to see full flight details here.`}
        </div>
      )}
    </div>
  );
};

export default IttFlightDetailCard;
