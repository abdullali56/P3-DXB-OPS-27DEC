# AOCC Overview Search Bar Visibility — Design

**Date:** 2026-12-29
**Status:** Approved (approach 1)
**Approach chosen:** Let the search box grow in the top filter row.

## Intent and why

The AOCC Overview search box is hard to see on desktop. It sits in a fixed 420 px area beside the operations counter card, so the input is only about 171 px wide and its placeholder cuts off to "Search flight, origin,".

## Goal

- On desktop (1024 px and wider), the AOCC Overview search input is at least about 260-300 px wide.
- The filters, counter card, search behavior, and placeholder stay the same.
- Check the result at 1024, 1280, and 1366 px in dark and light mode.

## Non-goals

- No new search feature, shortcut, or search panel.
- No change to search logic, suggestions, counts, or filters.
- No change to other screens or mobile behavior.

## Approaches considered

1. **Grow the search in the top row (chosen).** Widen the right-side group and set a search minimum width. Keeps the compact row. At 1024 px the filter chips may wrap to a second line.
2. **Give search its own full-width row.** Clear, but adds vertical space to the compact Overview.
3. **Header search button that opens a panel.** Most visible, but adds a new control and more work.

## Design

In `src/components/FilterBar.tsx`:

- Right group (search + counters): change `lg:w-[420px] lg:max-w-[45%]` to `lg:w-[540px] lg:max-w-[58%]`.
- Search wrapper: change `sm:min-w-[170px] sm:max-w-xs` to `sm:min-w-[260px] sm:max-w-md lg:min-w-[290px]`.
- Keep the input element, `aria-label="Search flights"`, placeholder, and all search handlers unchanged.

Expected input width on desktop: about 290 px, because the counter card takes the rest of the 540 px group.
