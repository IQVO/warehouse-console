import { useState, type CSSProperties, type FormEvent, type ReactElement } from "react";
import type { Scope } from "./scope";

export interface ScopeFormProps {
  scope: Scope;
  /** Why the scope cannot be asked for yet, shown beside the form. */
  problem: string | null;
  onSubmit: (scope: Scope) => void;
}

const field: CSSProperties = {
  padding: "8px 10px",
  borderRadius: "var(--wh-radius-md)",
  border: "1px solid var(--wh-color-border)",
  background: "var(--wh-color-bg-sunken)",
  color: "var(--wh-color-text)",
  fontFamily: "var(--wh-font-mono)",
  fontSize: "var(--wh-font-size-sm)",
};
const label: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: "var(--wh-font-size-xs)", color: "var(--wh-color-text-muted)" };

/**
 * What a report is cut by, and all of it: one site and a window of shift dates. There is deliberately no other control: no
 * associate to look up, no column to sort by and no field to filter on.
 */
export function ScopeForm({ scope, problem, onSubmit }: ScopeFormProps): ReactElement {
  const [draft, setDraft] = useState(scope);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    onSubmit(draft);
  };
  return (
    <form onSubmit={submit} aria-label="Site and window" style={{ display: "flex", gap: "var(--wh-space-3)", alignItems: "flex-end", flexWrap: "wrap" }}>
      <label style={label}>
        Site
        <input name="site" type="text" value={draft.site} onChange={(e) => setDraft({ ...draft, site: e.target.value })} style={field} />
      </label>
      <label style={label}>
        From
        <input name="from" type="date" value={draft.from} onChange={(e) => setDraft({ ...draft, from: e.target.value })} style={field} />
      </label>
      <label style={label}>
        To
        <input name="to" type="date" value={draft.to} onChange={(e) => setDraft({ ...draft, to: e.target.value })} style={field} />
      </label>
      <button
        type="submit"
        style={{ ...field, border: "none", background: "var(--wh-color-accent)", color: "#fff", fontWeight: 600, fontFamily: "inherit", cursor: "pointer" }}
      >
        Show report
      </button>
      {problem && (
        <p role="alert" style={{ margin: 0, color: "var(--wh-color-status-danger)", fontSize: "var(--wh-font-size-sm)" }}>
          {problem}
        </p>
      )}
    </form>
  );
}
