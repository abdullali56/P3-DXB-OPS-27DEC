/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Header } from '../components/Header';
import { DXBThemeProvider } from '../utils/themeSystem';
import { ThemeComplianceScanner } from '../utils/themeComplianceScanner';

let passed = 0;
let failed = 0;

function assert(name: string, condition: boolean, detail?: string): void {
  if (condition) {
    console.log(`  PASS: ${name}`);
    passed++;
  } else {
    console.error(`  FAIL: ${name}${detail ? ` -> ${detail}` : ''}`);
    failed++;
  }
}

const headerSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/Header.tsx'),
  'utf-8'
);
const pwaSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/PWAInstallButton.tsx'),
  'utf-8'
);

// --- Left side: inline one-line status ---
assert(
  'Left section becomes a row at lg with centered items',
  headerSource.includes('flex flex-col lg:flex-row lg:items-center gap-1 lg:gap-3 shrink min-w-0')
);
assert(
  'Desktop status pill stays on one line',
  /cursor-pointer transition-all whitespace-nowrap shrink-0 \$\{statusConfig\.pillClass\}/.test(headerSource)
);
assert(
  'Next Sync countdown shows only at 2xl and wider',
  headerSource.includes('hidden 2xl:inline text-[11px] border-l border-[var(--theme-border)]')
);
assert(
  'Sync cycle shows only at 2xl and wider',
  headerSource.includes('hidden 2xl:inline text-[10px] font-semibold border-l border-[var(--theme-border)]')
);
assert(
  'Desktop refresh icon shows only at 2xl and wider',
  headerSource.includes('hidden 2xl:inline-flex p-1.5 rounded-lg bg-[var(--theme-card-secondary)]')
);
assert(
  'Shift pill shows only at 2xl and wider',
  headerSource.includes('hidden 2xl:flex items-center gap-2 px-3 py-1.5 rounded-lg border')
);
assert(
  'Clock pill stays visible and unchanged',
  headerSource.includes('className="flex items-center gap-1 text-[10px] sm:text-xs font-mono tabular-nums')
);
assert(
  'Brand title never wraps onto two lines in the inline row',
  headerSource.includes('font-sans uppercase select-none whitespace-nowrap shrink-0')
);
assert(
  'Outer header row uses smaller side padding at 1024-1279 px',
  headerSource.includes('px-2.5 sm:px-6 lg:px-3 xl:px-4 2xl:px-6 py-1.5')
);

// --- No divider, no merged chip, no button resizing ---
assert('No divider span was added', !headerSource.includes('w-px h-5'));
assert('No merged HeaderClockShift component exists', !headerSource.includes('HeaderClockShift'));
assert(
  'Right-side buttons keep their old size classes',
  !headerSource.includes('w-9 h-9') && headerSource.includes('p-2.5 rounded-xl border transition-all')
);

// --- Install labels only at 2xl ---
assert(
  'Install App label shows only at 2xl and wider with title and aria-label',
  pwaSource.includes('<span className="hidden 2xl:inline">Install App</span>') &&
    pwaSource.includes('title="Install App"') &&
    pwaSource.includes('aria-label="Install App"')
);
assert(
  'Install on iOS label shows only at 2xl and wider with title and aria-label',
  pwaSource.includes('<span className="hidden 2xl:inline">Install on iOS</span>') &&
    pwaSource.includes('title="Install on iOS"') &&
    pwaSource.includes('aria-label="Install on iOS"')
);

// --- Theme compliance ---
const headerViolations = ThemeComplianceScanner.scanFileContent('src/components/Header.tsx', headerSource);
assert(
  `Header.tsx passes ThemeComplianceScanner (${headerViolations.violations.length} violations)`,
  headerViolations.violations.length === 0
);
const pwaViolations = ThemeComplianceScanner.scanFileContent('src/components/PWAInstallButton.tsx', pwaSource);
assert(
  `PWAInstallButton.tsx passes ThemeComplianceScanner (${pwaViolations.violations.length} violations)`,
  pwaViolations.violations.length === 0
);

// --- SSR markup ---
const html = renderToStaticMarkup(
  React.createElement(DXBThemeProvider, {
    userId: 'test-header-layout',
    children: React.createElement(Header, {
      activeTab: 'all',
      onSelectTab: () => {},
      isFetching: false,
      onRefresh: () => {},
      totalFlightsCount: 0,
    }),
  })
);
assert('Header renders the navigation landmark', html.includes('aria-label="Operational Navigation"'));
assert('Header renders the desktop status pill with single-line class', html.includes('whitespace-nowrap shrink-0'));
assert('Header renders the clock GST label', html.includes('GST'));
assert('Header markup has no divider span', !html.includes('w-px h-5'));

console.log(`=== HEADER LAYOUT IMPROVEMENT TESTS: ${passed} PASSED, ${failed} FAILED ===`);
if (failed > 0) {
  throw new Error(`${failed} Header layout improvement tests failed!`);
}
