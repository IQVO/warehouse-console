import type { ReactElement } from "react";
import { Card, DataTable, formatNumber, type Column } from "@warehouse/ui-kit";
import { ErrorCard, LoadingCard, ReportFrame } from "./ReportFrame";
import { MAX_PAGES, usePagedReport } from "./usePagedReport";
import { PAGE_LIMIT, type ListKind, type Scope } from "./scope";

/** One list report: which read it is, what it says, and how a row of its page is shown. */
export interface ListReportConfig<Row> {
  kind: ListKind;
  title: string;
  subtitle: string;
  /** What the producer says its figures leave out. */
  notes: readonly string[];
  cardTitle: string;
  columns: Column<Row>[];
  rowKey: (row: Row) => string;
  emptyText: string;
}

function ListBody<Row>({ config, scope }: { config: ListReportConfig<Row>; scope: Scope }): ReactElement {
  const report = usePagedReport<Row>(config.kind, scope);
  if (report.error) return <ErrorCard error={report.error} />;
  if (report.loading) return <LoadingCard />;
  const { rows } = report;
  return (
    <>
      <Card title={config.cardTitle} padded={false}>
        <DataTable<Row> columns={config.columns} rows={rows} rowKey={config.rowKey} emptyState={<div>{config.emptyText}</div>} />
      </Card>
      <div style={{ display: "flex", alignItems: "center", gap: "var(--wh-space-3)", flexWrap: "wrap" }}>
        <output style={{ margin: 0, color: "var(--wh-color-text-muted)", fontSize: "var(--wh-font-size-sm)" }}>
          {rows.length === 1 ? "1 row shown." : `${formatNumber(rows.length)} rows shown.`}
          {report.truncated && ` Stopped after ${formatNumber(MAX_PAGES * PAGE_LIMIT)} rows: narrow the window to see the rest.`}
        </output>
        {report.hasMore && (
          <button
            type="button"
            onClick={report.loadMore}
            disabled={report.loadingMore}
            aria-busy={report.loadingMore || undefined}
            style={{ padding: "8px 14px", borderRadius: "var(--wh-radius-md)", border: "1px solid var(--wh-color-border)", background: "transparent", color: "var(--wh-color-accent)", cursor: "pointer" }}
          >
            Show more
          </button>
        )}
        {report.moreError && (
          <span role="alert" style={{ color: "var(--wh-color-status-danger)", fontSize: "var(--wh-font-size-sm)" }}>
            The next page could not be read ({report.moreError.message}); the rows above are unchanged. Try again.
          </span>
        )}
      </div>
    </>
  );
}

/** A list report screen: the shared frame and a bounded table that pages by cursor on request. */
export function ListReportScreen<Row>({ config }: { config: ListReportConfig<Row> }): ReactElement {
  return (
    <ReportFrame title={config.title} subtitle={config.subtitle} notes={config.notes}>
      {(scope) => <ListBody config={config} scope={scope} />}
    </ReportFrame>
  );
}
