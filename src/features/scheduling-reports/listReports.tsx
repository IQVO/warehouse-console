import { formatNumber } from "@warehouse/ui-kit";
import type { ListReportConfig } from "./ListReportScreen";
import { RateCell } from "./rateCell";
import type { AdherenceRowDto, CoverageRowDto, FlexRowDto, StabilityRowDto } from "./types";

/**
 * The four list reports of workforce-scheduling (GET /reports/coverage, /stability, /adherence, /flex). Each row is an
 * aggregate: a shift date, a path or a shift, and counts of heads. No column names, sorts by or filters on an individual,
 * because no row carries one; the rows stay in the order the producer pages them.
 *
 * A rate is never computed here. The producer sends it (null where its denominator is zero); the console only writes it
 * next to the two counts it is a share of.
 */
const right = "right" as const;

export const coverageReport: ListReportConfig<CoverageRowDto> = {
  kind: "coverage",
  title: "Workforce Scheduling: Coverage",
  subtitle: "Heads the labour plans require against heads scheduled on published rosters, per shift date and path. One site.",
  notes: [
    "Only the shifts and paths that announced a gap at least once are counted: a shift covered from the first moment is absent, so coverage reads lower than the whole roster's.",
  ],
  cardTitle: "Coverage by Shift Date / Path",
  columns: [
    { key: "shift_date", header: "Shift Date", render: (r) => r.shift_date },
    { key: "path_id", header: "Path", render: (r) => r.path_id },
    { key: "required_heads", header: "Required", align: right, render: (r) => formatNumber(r.required_heads) },
    { key: "scheduled_heads", header: "Scheduled", align: right, render: (r) => formatNumber(r.scheduled_heads) },
    { key: "gap_heads", header: "Gap", align: right, render: (r) => formatNumber(r.gap_heads) },
    { key: "surplus_heads", header: "Surplus", align: right, render: (r) => formatNumber(r.surplus_heads) },
    {
      key: "coverage",
      header: "Coverage",
      align: right,
      render: (r) => <RateCell rate={r.coverage} part={r.counted_heads} whole={r.required_heads} />,
    },
  ],
  rowKey: (r) => `${r.shift_date}|${r.path_id}`,
  emptyText: "No coverage figures in this window.",
};

export const stabilityReport: ListReportConfig<StabilityRowDto> = {
  kind: "stability",
  title: "Workforce Scheduling: Schedule Stability",
  subtitle: "Assignments added to or removed from a published roster inside the notice window, per ISO week. One site.",
  notes: ["These are counts of changes, not a share: no head count is a denominator of stability. A week cut by the window holds only the shift dates inside it."],
  cardTitle: "Late Changes by Week",
  columns: [
    { key: "week_start", header: "Week Starting", render: (r) => r.week_start },
    { key: "late_added", header: "Added", align: right, render: (r) => formatNumber(r.late_added) },
    { key: "late_removed", header: "Removed", align: right, render: (r) => formatNumber(r.late_removed) },
    { key: "late_changes", header: "Late Changes", align: right, render: (r) => formatNumber(r.late_changes) },
  ],
  rowKey: (r) => r.week_start,
  emptyText: "No late changes in this window.",
};

export const adherenceReport: ListReportConfig<AdherenceRowDto> = {
  kind: "adherence",
  title: "Workforce Scheduling: Adherence",
  subtitle: "No shows and late starts as counts of heads, per shift date and shift. Aggregated: a row never says which associate. One site.",
  notes: [
    "Only shifts that have started are counted. Where the attendance facts of the floor are not collected, every miss reads zero: a zero here is not proof that nobody missed.",
  ],
  cardTitle: "Adherence by Shift Date / Shift",
  columns: [
    { key: "shift_date", header: "Shift Date", render: (r) => r.shift_date },
    { key: "shift_code", header: "Shift", render: (r) => r.shift_code },
    { key: "scheduled_heads", header: "Scheduled", align: right, render: (r) => formatNumber(r.scheduled_heads) },
    { key: "no_show_rate", header: "No-Show Rate", align: right, render: (r) => <RateCell rate={r.no_show_rate} part={r.no_shows} whole={r.scheduled_heads} /> },
    { key: "late_rate", header: "Late Rate", align: right, render: (r) => <RateCell rate={r.late_rate} part={r.late_starts} whole={r.scheduled_heads} /> },
    {
      key: "miss_rate",
      header: "Miss Rate",
      align: right,
      render: (r) => <RateCell rate={r.miss_rate} part={r.no_shows + r.late_starts} whole={r.scheduled_heads} />,
    },
  ],
  rowKey: (r) => `${r.shift_date}|${r.shift_code}`,
  emptyText: "No shifts have started in this window.",
};

export const flexReport: ListReportConfig<FlexRowDto> = {
  kind: "flex",
  title: "Workforce Scheduling: Flex Offers",
  subtitle: "Voluntary extra time (VET) fill and voluntary time off (VTO) uptake, per shift date. One site.",
  notes: ["Counts are over each offer in its latest state. The offers of a cancelled shift count: they ended as cancelled."],
  cardTitle: "Flex Offers by Shift Date",
  columns: [
    { key: "shift_date", header: "Shift Date", render: (r) => r.shift_date },
    { key: "vet_offers_opened", header: "VET Opened", align: right, render: (r) => formatNumber(r.vet_offers_opened) },
    { key: "vet_fill_rate", header: "VET Fill Rate", align: right, render: (r) => <RateCell rate={r.vet_fill_rate} part={r.vet_offers_filled} whole={r.vet_offers_opened} /> },
    {
      key: "vet_head_fill_rate",
      header: "VET Head Fill Rate",
      align: right,
      render: (r) => <RateCell rate={r.vet_head_fill_rate} part={r.vet_ended_heads_accepted} whole={r.vet_ended_heads_offered} />,
    },
    { key: "vto_offers_opened", header: "VTO Opened", align: right, render: (r) => formatNumber(r.vto_offers_opened) },
    { key: "vto_uptake", header: "VTO Uptake", align: right, render: (r) => <RateCell rate={r.vto_uptake} part={r.vto_heads_accepted} whole={r.vto_heads_offered} /> },
  ],
  rowKey: (r) => r.shift_date,
  emptyText: "No flex offers in this window.",
};
