# Plan: ITT Bus Routes & Live Countdown (2026-12-30)

## Goal

Update the ITT Bus Routes & Schedule with the verified timings from the
"Inter Terminal Transfer - Schedule JUL-2023 v.02.01" workbook, and add an
ITT Bus Live Countdown to the ITT Bus Operations screen. The result must be
easy to use on desktop and mobile.

## Scope

1. Populate the six reference routes with the workbook schedule (frequency,
   first/last departure, travel duration) and mark them active and verified.
2. Add an `IttBusLiveCountdown` component that reads routes from the server
   and shows, per line: name/colour, frequency, next bus time, and minutes
   until the next bus. Refresh the clock every 30 seconds.
3. Place the countdown on the Operations page of the all-in-one ITT Bus screen.
4. Keep the layout responsive: compact table on desktop, stacked cards on mobile.

## Data (from the workbook)

| Route (colour) | From -> To | Frequency (min) | First | Last | Duration (min) |
| --- | --- | --- | --- | --- | --- |
| CC to CA (Orange) | CC -> CA | 8 | 00:10 | 23:46 | 26 |
| T2 to CB Q (Green) | T2 -> CB Q | 15 | 00:10 | 23:50 | 50 |
| CD to CB Q (Brown) | CD -> CB Q | 20 | 00:00 | 23:35 | 20 |
| T2 to CC (Purple) | T2 -> CC | 21 | 00:05 | 23:44 | 44 |
| CA to T2 (Red) | CA -> T2 | 35 | 00:00 | 23:55 | 70 |
| T2 to CD (Sky Blue) | T2 -> CD | 40 | 00:10 | 23:30 | 32 |

## Tasks

1. Update `src/utils/ittBusRoutes.ts` seed and `src/data/itt-bus-routes.seed.json`.
2. Update test assertions in `ittBusRoutes.test.ts` and `ittBusRoutesApi.test.ts`.
3. Create `src/components/ittbus/IttBusLiveCountdown.tsx`.
4. Wire it into `IttBusOperationsScreen.tsx`.
5. Run checks: tsc, ittBusRoutes, ittBusRoutesApi, ittBusWindows, build.

## Checks

- `npx tsc --noEmit`
- `npm run test:itt` (or the specific itt tests)
- `npm run build`