# ITT Bus Confirm Arrival — Open Chat Login When Not Signed In

## Goal
When an operator is not signed in, confirming a bus arrival should not fail silently with "Sign in as an operator to mark arrived." Instead, the chat drawer should open so the operator can join, then retry.

## Approach
- Server: `getFlightNotesOperator` matches by exact client id only (no name/id fallback).
- Client (`IttBusOperationsScreen.confirmArrive`): if `operatorId` is empty, show a clear message and dispatch `dxb:open-chat` to auto-open the chat drawer.
- App: listen for `dxb:open-chat` and set `isChatDrawerOpen = true`.

## Files
- Modify: `server.ts` (getFlightNotesOperator)
- Modify: `src/components/ittbus/IttBusOperationsScreen.tsx` (confirmArrive guard)
- Modify: `src/App.tsx` (dxb:open-chat listener)

## Verification
- `npx tsc --noEmit` passes.
- `npm run build` succeeds.
- Temp server boots cleanly.
- Port 3000 untouched.