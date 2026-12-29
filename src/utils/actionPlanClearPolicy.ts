/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const ACTION_PLAN_CLEAR_WINDOW_TEXT = '04:00-05:00 and 16:00-17:00 GST';
export const DEFAULT_ADMIN_PASSWORD = '2026';
export const CLEAR_LOCKED_MESSAGE = `Action Plan Clear is locked. Available ${ACTION_PLAN_CLEAR_WINDOW_TEXT}, or enter the admin password to clear now.`;
export const CLEAR_WRONG_PASSWORD_MESSAGE = 'Incorrect admin password.';

/** Clear is open only in the GST hours 04:xx and 16:xx. */
export function isActionPlanClearWindowOpen(date: Date = new Date()): boolean {
  const hourText = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  const hour = Number(hourText);
  return hour === 4 || hour === 16;
}

export function checkActionPlanClear(
  date: Date,
  adminPassword: string | undefined,
  configuredPassword: string
): { allowed: boolean; error?: string } {
  if (isActionPlanClearWindowOpen(date)) return { allowed: true };
  if (!adminPassword) return { allowed: false, error: CLEAR_LOCKED_MESSAGE };
  if (adminPassword.trim() !== configuredPassword) {
    return { allowed: false, error: CLEAR_WRONG_PASSWORD_MESSAGE };
  }
  return { allowed: true };
}
