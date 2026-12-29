import fs from 'fs';
import path from 'path';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (ok) {
    console.log(`  PASS: ${name}`);
    passed++;
  } else {
    console.error(`  FAIL: ${name}${detail ? ' -> ' + detail : ''}`);
    failed++;
  }
}

const filterBarPath = 'src/components/FilterBar.tsx';
const src = fs.readFileSync(path.resolve(process.cwd(), filterBarPath), 'utf-8');

check(
  'Right group is wider on large screens',
  src.includes('lg:w-[540px] lg:max-w-[58%]') && !src.includes('lg:w-[420px] lg:max-w-[45%]')
);
check(
  'Search wrapper has a 260px minimum and no small max cap',
  src.includes('sm:min-w-[260px] sm:max-w-md lg:min-w-[290px]') &&
    !src.includes('sm:min-w-[170px] sm:max-w-xs')
);
check(
  'Search input label and placeholder are unchanged',
  src.includes('aria-label="Search flights"') &&
    src.includes('placeholder="Search flight, origin, gate..."')
);
check(
  'Search stays in a single flex row with the counters',
  src.includes('order-2 lg:order-2 flex flex-col sm:flex-row') &&
    src.includes('relative w-full sm:w-auto sm:flex-1')
);

console.log(`=== AOCC OVERVIEW SEARCH BAR LAYOUT TESTS: ${passed} PASSED, ${failed} FAILED ===`);
if (failed > 0) process.exit(1);
