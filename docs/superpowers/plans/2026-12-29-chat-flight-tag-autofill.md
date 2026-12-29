# Chat Flight Tag Auto-Fill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Auto-fill the Flight, Stand, and Gate chat tags when a chat message mentions a live arrival or departure flight.

**Architecture:** Add a small pure resolver that extracts flight numbers from message text and matches them to `liveFlights`. Call it from `ChatView` while the user types. Keep manual tag selection and clearing working.

**Tech Stack:** React, TypeScript, Vitest, existing `DxbRawFlight` type.

**Spec:** None supplied; this plan captures the requested behavior.

## Global Constraints

- No new npm dependencies.
- Use theme tokens and existing UI patterns.
- Keep the change focused on `ChatView`.
- Preserve manual tag editing and clearing.
- Do not change sent message shape.
- Run `npm run lint`, `npm run build`, and the new unit test.

## Review Focus

- A message with two flight numbers should not overwrite a manually chosen tag unless the chosen tag came from the resolver.
- A flight number that is not in the live feed should leave tags unchanged.
- Clearing the input should not erase tags the user entered by hand.
- Flight numbers with spaces, such as `EK 030`, should match live flight numbers.
- Stand and gate values should come from the matched live flight.

---

### Task 1: Add a flight tag resolver utility

**Files:**
- Create: `src/utils/chatFlightTagResolver.ts`
- Test: `src/tests/chatFlightTagResolver.test.ts`

**Interfaces:**
- Produces: `normalizeFlightNumber(value?: string): string`
- Produces: `extractFlightNumbers(text: string): string[]`
- Produces: `resolveChatFlightTags(text: string, liveFlights: DxbRawFlight[]): { flightTag?: string; standTag?: string; gateTag?: string; matchedFlight?: DxbRawFlight }`

- [ ] **Step 1: Write the failing test**

Test normalization, extraction, matching, stand/gate return, and no match.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/tests/chatFlightTagResolver.test.ts`
Expected: FAIL because the utility does not exist.

- [ ] **Step 3: Implement the utility**

Use a regex such as `/\b([A-Z]{2,3})\s?(\d{1,4}[A-Z]?)\b/g`.
Normalize by removing spaces and uppercasing.
Match the first extracted number to `liveFlights` using normalized `flightNumber`.
Return `flightTag`, `aircraftParkingPosition`, and `gateNumber` from the matched flight.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run src/tests/chatFlightTagResolver.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/utils/chatFlightTagResolver.ts src/tests/chatFlightTagResolver.test.ts
git commit -m "feat: add chat flight tag resolver"
```

---

### Task 2: Auto-fill tags while typing in ChatView

**Files:**
- Modify: `src/components/ChatView.tsx`

**Interfaces:**
- Consumes: `resolveChatFlightTags` from `src/utils/chatFlightTagResolver.ts`
- Modifies: `handleInputChange`
- Adds state: `autoTaggedFlight: string`

- [ ] **Step 1: Add the resolver import and state**

Import `resolveChatFlightTags`.
Add `const [autoTaggedFlight, setAutoTaggedFlight] = useState('');`.

- [ ] **Step 2: Update `handleInputChange`**

After `setInputText`, call `resolveChatFlightTags(e.target.value, liveFlights)`.
If a match exists:
- If `flightTag` is empty or equals `autoTaggedFlight`, set `flightTag`, `standTag`, and `gateTag` from the match.
- Set `autoTaggedFlight` to the matched flight number.
If no match exists:
- Set `autoTaggedFlight` to `''`.
- Do not clear existing tags.

- [ ] **Step 3: Mark manual picker selection as manual**

In the flight picker `onClick`, set `autoTaggedFlight` to the selected flight number after setting tags. This prevents the resolver from overwriting a manual selection with a different typed flight.

- [ ] **Step 4: Run lint and build**

Run: `npm run lint`
Run: `npm run build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/ChatView.tsx
git commit -m "feat: auto-fill chat tags from mentioned flights"
```

---

### Task 3: Optional follow-up for ChatDrawer

**Files:**
- Modify: `src/components/ChatDrawer.tsx`

- [ ] **Step 1: Reuse the same resolver**

Apply the same `handleInputChange` logic to `ChatDrawer`. This is optional and can be skipped if the full AOCC chat is the only target.

- [ ] **Step 2: Run lint and build**

Run: `npm run lint`
Run: `npm run build`
Expected: PASS.

---

### Task 4: Verify behavior

- [ ] **Step 1: Run unit tests**

Run: `npm run test -- src/tests/chatFlightTagResolver.test.ts`
Expected: PASS.

- [ ] **Step 2: Manual check**

1. Open AOCC Communications.
2. Type a live flight number, such as `EK184`.
3. Confirm Flight, Stand, and Gate tags fill.
4. Type a second live flight number and confirm tags update.
5. Clear the input and confirm tags remain.
6. Click the `+` tag picker and confirm manual selection still works.

---

### Self-Review

Spec coverage:
- Auto-fill from mentioned live flight: Task 1 and Task 2.
- Stand and gate values: Task 1.
- Manual selection remains usable: Task 2.
- No new dependencies: Global Constraints.

Open questions:
- Should auto-fill happen only when the user types the word "arrival" or "departure"? This plan fills for any live flight number, because all live flights are arrivals or departures.
- Should tags clear automatically when the input is cleared? This plan keeps them, to protect manual entries.