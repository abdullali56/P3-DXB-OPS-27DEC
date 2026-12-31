/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Status chip for an ITT bus trip. Colour is always paired with a text label.
 */
import React from 'react';
import type { IttBusTrip } from '../../utils/ittBusTrips';

export function IttBusStatusChip({ status }: { status: IttBusTrip['status'] }) {
  const cls =
    status === 'Pending'
      ? 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]'
      : status === 'Assigned'
        ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30'
        : status === 'Arrived'
          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
          : status === 'Cancelled'
            ? 'bg-[var(--theme-bg)] text-[var(--theme-text-secondary)] border-[var(--theme-border)]'
            : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border whitespace-nowrap ${cls}`}>
      {status}
    </span>
  );
}

export default IttBusStatusChip;
