import type { ReactElement, ReactNode } from "react";
import { Card, formatInstant, formatNumber, KpiStat, useFetch } from "@warehouse/ui-kit";
import { OvertimeCard } from "./OvertimeCard";
import { formatRate, ofTotal } from "./rate";
import { ErrorCard, LoadingCard, ReportFrame } from "./ReportFrame";
import { reportUrl, type Scope } from "./scope";
import type { SummaryDto } from "./types";

export type SummaryView = "overview" | "overtime";

const GRID = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "var(--wh-space-4)" } as const;

/** A rate tile: the producer's rate (the dash where its denominator is zero), over the two counts it is a share of. */
function RateStat({ label, rate, caption }: { label: string; rate: number | null; caption: string }): ReactElement {
  return <KpiStat label={label} value={rate === null ? null : formatRate(rate)} caption={caption} />;
}

function Group({ name, children }: { name: string; children: ReactNode }): ReactElement {
  return (
    <section aria-label={name}>
      <Card title={name}>
        <div style={GRID}>{children}</div>
      </Card>
    </section>
  );
}

function Overview({ data }: { data: SummaryDto }): ReactElement {
  const { coverage, stability, adherence, flex } = data;
  return (
    <>
      <p style={{ margin: 0, color: "var(--wh-color-text-muted)" }}>
        {data.site} · {data.from} to {data.to}. Each figure is the sum of its report's rows, and a rate is the ratio of the sums. Adherence counts the
        shifts that had started as of {formatInstant(data.as_of)}.
      </p>
      <Group name="Coverage">
        <RateStat
          label="Coverage"
          rate={coverage.coverage}
          caption={`${ofTotal(coverage.counted_heads, coverage.required_heads)} heads · gap ${formatNumber(coverage.gap_heads)} · surplus ${formatNumber(coverage.surplus_heads)}`}
        />
      </Group>
      <Group name="Schedule stability">
        <KpiStat label="Late changes" value={stability.late_changes} caption={`${formatNumber(stability.late_added)} added · ${formatNumber(stability.late_removed)} removed`} />
      </Group>
      <Group name="Adherence">
        <RateStat label="No-show rate" rate={adherence.no_show_rate} caption={`${ofTotal(adherence.no_shows, adherence.scheduled_heads)} heads`} />
        <RateStat label="Late rate" rate={adherence.late_rate} caption={`${ofTotal(adherence.late_starts, adherence.scheduled_heads)} heads`} />
        <RateStat label="Miss rate" rate={adherence.miss_rate} caption={`${ofTotal(adherence.no_shows + adherence.late_starts, adherence.scheduled_heads)} heads`} />
      </Group>
      <Group name="Flex offers">
        <RateStat label="VET fill rate" rate={flex.vet_fill_rate} caption={`${ofTotal(flex.vet_offers_filled, flex.vet_offers_opened)} offers`} />
        <RateStat label="VET head fill rate" rate={flex.vet_head_fill_rate} caption={`${ofTotal(flex.vet_ended_heads_accepted, flex.vet_ended_heads_offered)} heads`} />
        <RateStat label="VTO uptake" rate={flex.vto_uptake} caption={`${ofTotal(flex.vto_heads_accepted, flex.vto_heads_offered)} heads`} />
      </Group>
      <OvertimeCard overtime={data.overtime} />
    </>
  );
}

function SummaryBody({ view, scope }: { view: SummaryView; scope: Scope }): ReactElement {
  const { data, loading, error } = useFetch<SummaryDto>(reportUrl("summary", scope));
  if (error && !data) return <ErrorCard error={error} />;
  if (!data) return loading ? <LoadingCard /> : <></>;
  return view === "overtime" ? <OvertimeCard overtime={data.overtime} /> : <Overview data={data} />;
}

const COPY: Record<SummaryView, { title: string; subtitle: string; notes: string[] }> = {
  overview: {
    title: "Workforce Scheduling: KPI Summary",
    subtitle: "Coverage, schedule stability, adherence and flex offers of one site over a window, as the sums of their reports.",
    notes: ["Every figure is a count of heads or a share of them. No associate is named, and none is shown."],
  },
  overtime: {
    title: "Workforce Scheduling: Overtime Share",
    subtitle: "The share of scheduled hours above the site's regular threshold, where the producer can compute it.",
    notes: [],
  },
};

/** The two screens read from GET /reports/summary: the KPI overview, and the overtime share on its own. */
export function SummaryScreen({ view }: { view: SummaryView }): ReactElement {
  const { title, subtitle, notes } = COPY[view];
  return (
    <ReportFrame title={title} subtitle={subtitle} notes={notes}>
      {(scope) => <SummaryBody view={view} scope={scope} />}
    </ReportFrame>
  );
}
