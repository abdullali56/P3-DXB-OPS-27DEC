import assert from 'node:assert/strict';
import { applyCompactPlacardHeader } from '../utils/placardHeaderVisibility';
import { DEFAULT_PLACARD_STYLING } from '../types/placard';

const hidden = applyCompactPlacardHeader(DEFAULT_PLACARD_STYLING, true);
assert.equal(hidden.showHeader, false);
assert.equal(hidden.showEmiratesLogo, false);
assert.equal(hidden.showInbound, false);
assert.equal(hidden.showRemarks, false);

const shown = applyCompactPlacardHeader(DEFAULT_PLACARD_STYLING, false);
assert.equal(shown.showHeader, true);
assert.equal(shown.showEmiratesLogo, true);
assert.equal(shown.showInbound, true);
assert.equal(shown.showRemarks, true);

console.log('--- PLACARD HEADER VISIBILITY TESTS PASSED ---');
