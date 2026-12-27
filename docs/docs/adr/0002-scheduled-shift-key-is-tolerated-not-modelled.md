---
id: 0002-scheduled-shift-key-is-tolerated-not-modelled
title: 0002 — The optional scheduled shift key is tolerated, not modelled
sidebar_label: 0002 · Scheduled shift key tolerated
description: The fleet adds an optional scheduled_shift_id next to the legacy shift_id; this shell shows, forwards and sends no shift id, so it tolerates the key and a contract test fails the day a read response declares one.
---

# 0002 — The optional scheduled shift key is tolerated, not modelled

**Status:** Accepted

## Context

The fleet is adding an optional `scheduled_shift_id` (camelCase `scheduledShiftId`
on the camelCase surfaces): the id of a workforce-scheduling `ScheduledShift`. It
is **additive** and sits **next to** the legacy free-string `shift_id`, which stays
required wherever it is required today and keeps its meaning. Producers that carry
both do so on their own payloads (`warehouse-planning`'s labour plan,
`warehouse-ops-agent`'s labor reallocation proposal).

What is true of this repository on `develop`:

- No file under `src/` names a shift id (`git grep -n -i 'shift_id\|shiftId' -- src`
  finds nothing). The only shift words on a screen are the workforce-management
  report's counters `shiftsStarted` and `shiftsEnded`.
- The two pinned specs that declare a shift id (`contracts/warehouse-planning`
  `/labour-plans/...`, `contracts/warehouse-ops-agent` `/flow-balance/{pathId}` and
  `POST /labor-reallocation/proposals`) describe operations the console never calls.
  Every response the console does read (`src/test/contract/readers.ts`) is free of a
  shift id; the Floor read and the order/dashboard reads are typed `GenericJSON` by
  the producer.
- The console sends nothing but `GET`s, so it has no request to add the key to.
- The strict oracle that holds every mocked fixture to its pinned schema (ajv,
  `src/test/contract/openapi.ts`) rejects an unknown property only where a spec says
  `additionalProperties: false`; the screens read named fields and ignore the rest.

## Decision

We will **tolerate** the optional key and **not model it**.

- **Reads** (`warehouse-ops-agent` BFF reads, the per-context report and freshness
  reads, the Contexts badges): accept a payload with or without `scheduled_shift_id`
  or `scheduledShiftId`, on any object. No response type gains a field, and no screen
  shows or forwards the key, because no screen shows a shift id today. We invent no
  UI for it.
- **Sends**: there are none, so nothing passes the key through. If the console ever
  sends a shift id, it forwards an optional `scheduled_shift_id` unchanged when
  present and leaves the legacy `shift_id` as it is.
- **Pins**: not touched by this decision. No pinned spec a console reader reads
  declares the key, so no copy had to change for it.
- **The legacy `shift_id` stays**, wherever it appears. It is not renamed, not made
  optional, and not derived from the new key.
- A contract test (`src/contract/scheduledShift.contract.test.tsx`) holds this:
  S1 fails when a pinned spec starts declaring a shift id on a response the console
  reads, so the reader is decided one by one at that moment (show it only where the
  screen already shows a shift id, otherwise leave it tolerated); S2 shows that the
  strict fixture oracle accepts the key on any object, and still accepts a body
  without it; S3 shows that every report screen and the Floor render the same with the
  key on every object as without it, and never print its value.

## Consequences

### Easier

- A producer can start emitting the key on a payload the console reads, or a pin
  refresh can bring it in, without a console release.
- The decision per reader is forced to be explicit the day a read response declares
  a shift id, instead of being discovered on a screen.

### Harder

- The console cannot tell an operator which scheduled shift a figure belongs to; if
  that is wanted, it is a new screen decision (and an ADR), not a side effect of this
  one.
- S1 matches property names with `/shift_?id/i`, so a differently spelled shift key
  (`shiftCode`) is not caught; the next person to add one extends the pattern.
- S3 compares the visible text of whole screens, so a legitimate future display of the
  key makes it fail on purpose: that change updates the test and this record together.
