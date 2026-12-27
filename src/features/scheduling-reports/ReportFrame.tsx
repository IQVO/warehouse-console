import type { ReactElement, ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Card, FreshnessBadge, useFetch } from "@warehouse/ui-kit";
import { useDocumentTitle } from "../../shell/useDocumentTitle";
import { FreshnessNotice, STALE_AFTER_SECONDS } from "./FreshnessNotice";
import { ScopeForm } from "./ScopeForm";
import { freshnessUrl, scopeFromParams, scopeProblem, type Scope } from "./scope";
import type { FreshnessDto } from "./types";

const COLUMN = { display: "flex", flexDirection: "column", gap: "var(--wh-space-5)" } as const;

export function LoadingCard(): ReactElement {
  return (
    <Card title="Loading…">
      <div style={{ color: "var(--wh-color-text-muted)" }}>Reading the analytical projection from workforce-scheduling…</div>
    </Card>
  );
}

export function ErrorCard({ error }: { error: Error }): ReactElement {
  return (
    <Card title="Report temporarily unavailable">
      <div style={{ color: "var(--wh-color-status-danger)" }}>Couldn't reach workforce-scheduling's reports service: {error.message}</div>
      <div style={{ color: "var(--wh-color-text-muted)", marginTop: "var(--wh-space-2)" }}>
        No numbers are shown rather than stale or invented ones. Retry once the service is reachable.
      </div>
    </Card>
  );
}

export interface ReportFrameProps {
  title: string;
  subtitle: string;
  /** Plain-language limits of the figures, shown under the title (what the producer says its numbers do not cover). */
  notes: readonly string[];
  /** The body for a scope the producer accepts; never called while the site or window is missing or refused. */
  children: (scope: Scope) => ReactNode;
}

/**
 * What every workforce-scheduling report screen shares: the title, the freshness badge and stale banner, the site and
 * window form (kept in the address, so a report can be linked), and the rule that nothing is requested until the scope is
 * one the producer accepts. The figures are aggregates of heads for one site; the frame offers no other way to cut them.
 */
export function ReportFrame({ title, subtitle, notes, children }: ReportFrameProps): ReactElement {
  useDocumentTitle(title);
  const [params, setParams] = useSearchParams();
  const freshness = useFetch<FreshnessDto>(freshnessUrl());
  const scope = scopeFromParams(params);
  const problem = scopeProblem(scope);
  const lag = freshness.data?.lag_seconds ?? null;
  return (
    <div style={COLUMN}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "var(--wh-space-4)", flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: "var(--wh-font-size-2xl)", margin: 0 }}>{title}</h1>
          <p style={{ color: "var(--wh-color-text-muted)", marginTop: 4 }}>{subtitle}</p>
        </div>
        <FreshnessBadge lagSeconds={lag} staleThresholdSeconds={STALE_AFTER_SECONDS} />
      </div>
      <ScopeForm
        key={`${scope.site}|${scope.from}|${scope.to}`}
        scope={scope}
        problem={problem}
        onSubmit={(next) => setParams({ site: next.site, from: next.from, to: next.to })}
      />
      <FreshnessNotice freshness={freshness} />
      {notes.map((note) => (
        <p key={note} style={{ margin: 0, color: "var(--wh-color-text-muted)", fontSize: "var(--wh-font-size-sm)" }}>
          {note}
        </p>
      ))}
      {problem === null && children(scope)}
    </div>
  );
}
