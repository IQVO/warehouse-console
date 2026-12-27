---
id: 0003-scheduling-reports-are-aggregates-only
title: 0003 — workforce-scheduling's reports are shown as aggregates only
sidebar_label: 0003 · Scheduling reports aggregates only
description: The console shows workforce-scheduling's KPI reports as counts of heads and shares of them for one site; it never shows, requests, sorts, filters or ranks an individual associate, and contract tests fail the day a response or a screen gains a field that names one.
---

# 0003 — workforce-scheduling's reports are shown as aggregates only

**Status:** Accepted

## Context

`workforce-scheduling` serves its workforce KPIs from a separate read-only binary
(`cmd/scheduling-reports`, spec `apis/openapi-reports.yaml`, pinned here as
`contracts/workforce-scheduling/openapi-reports.yaml`). What is true of that API
and of this repository on `develop`:

- Every figure is a count of heads or a share of them. The producer's projection
  holds no associate id; no route, field or filter names an associate. Its
  adherence report says how many heads missed, never which.
- Five KPIs, from six reads: `GET /reports/coverage` (per shift date and path),
  `/stability` (late changes per ISO week), `/adherence` (no shows and late starts per
  shift date and shift), `/flex` (VET fill rate and VTO uptake per shift date) and
  `/summary` (all of them as sums over a window, plus the overtime share).
  `GET /reports/freshness` says how far the projection trails the event stream.
- Every report names one `site` and a window of at most 366 days, lists are keyset
  paged (`limit` 1 to 500, `cursor`, answer `{items, nextCursor}`), and a rate is a
  number in [0, 1] or `null` where its denominator is zero.
- The overtime share is **not computable** from the producer's events. `/summary`
  carries `overtime: { available: false, reason, missing_field }` and no figure.
- The existing per-context report screens (`ContextReportScreen`) fetch one fixed
  URL per config, computed when the bundle loads. These reports need a site and a
  window chosen by the operator and a cursor per page, which that shape cannot carry.

## Decision

We will show these reports as **aggregates only**, on a screen set of their own in
`src/features/scheduling-reports/`, routed at `/reports/workforce-scheduling` (the KPI
summary) and `/reports/workforce-scheduling-{coverage,stability,adherence,flex,overtime}`.

- **No associate is ever shown, requested, sorted, filtered or ranked.** The only
  controls are the site and the window; the only request parameters are `site`,
  `from`, `to`, `limit` and `cursor`. Rows stay in the order the producer pages them.
  Adherence is a report, not a measure of anyone's work, and nothing here scores,
  rates or ranks: not people, not sites, not shifts. Copy and code use none of that
  vocabulary.
- **A rate is the producer's, shown beside its counts.** The console never computes
  a rate; it writes the producer's rate next to the two counts it is a share of
  ("80%", "24 of 30"), so a figure is never shown without its denominator. A `null`
  rate is the dash, never `0%`.
- **The overtime share is shown as not available**, with the producer's reason and the
  field it names as missing. It is never `0%`, and if the producer one day says it is
  available without sending a figure, the screen says exactly that.
- **A page at a time.** A list asks for 100 rows, then follows `nextCursor` only when
  the operator asks ("Show more"), repeating the site and window with each cursor, and
  stops offering more after 20 pages. A page that fails after the first keeps the rows
  already shown.
- **Freshness is shown, and a lagging projection is said to be.** The badge shows the
  lag; a banner says so when the projection trails the stream by more than 120 s (the
  ui-kit badge's own default, passed explicitly so the two agree; the producer
  publishes no threshold), when the lag cannot be read, or when the projection has
  applied no event yet (an empty report may then only mean nothing is counted).
- **Honest limits stay on screen**: coverage covers only the shifts that announced a
  gap, and an adherence zero is not proof of attendance where the floor's attendance
  facts are not collected.
- **Ratchets hold all of it** (`src/contract/schedulingAggregates.contract.test.tsx`):
  the pinned response schemas declare exactly the properties listed in
  `src/test/contract/aggregateOnly.ts`, so a producer that adds a field fails the build
  until a person decides it, and none may name a person; the query parameters of the spec
  and of every request are the five above; a mocked response that names an associate is
  refused by the fixture oracle (the spec alone would let it through); no type a screen
  reads or takes has such a property; no screen source or visible text uses scoring,
  rating or ranking words or sorts rows. Each ratchet has a test that proves it can fail.

## Consequences

### Easier

- A producer cannot add a per-associate field, or a console change cannot start
  showing one, without a test failing and this record being revisited.
- The screens show the producer's figures without re-deriving any of them, so the
  console cannot disagree with the reports API about a rate.
- A new report of the same API is a config in `listReports.tsx`, a row in
  `registry.tsx` and a reader in `src/test/contract/readers.ts`.

### Harder

- These screens are a second report family next to `REPORT_ROUTES`, not entries of it:
  `ContextReportConfig` cannot carry a site, a window and a cursor, and widening it
  would have changed 21 screens. A later decision may fold them together.
- The ratchet is an exact list: an innocent new aggregate field also fails it until it
  is added to `ALLOWED_PROPERTIES`. That is the point, and the cost.
- The stale threshold (120 s) is a console decision, not the backend's, like the
  ui-kit badge it matches.
- An operator cannot ask "who": by decision. A question about an individual is for the
  owner of that individual's data, not for this report.
- The reports service is not yet routed at the gateway (`/api/workforce-scheduling/reports`
  has no Kong route in `warehouse-infra`): until it is, the screens show their error card.
