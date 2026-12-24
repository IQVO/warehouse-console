import axe from "axe-core";
import type { AxeResults, Result } from "axe-core";

/**
 * Accessibility oracle for rendered pages and components (axe-core, the engine behind every mainstream a11y checker;
 * same configuration as warehouse-ui-kit's src/test/a11y.ts).
 *
 * Two rules are off, with the reason, because jsdom cannot answer them and a rule that always passes or always
 * fails is noise:
 *  - `color-contrast`: jsdom has no layout or computed colour. Contrast is the design tokens' business and is
 *    pinned where it is decidable, in warehouse-ui-kit (`src/tokens/tokens.test.ts`); this app adds no colours of
 *    its own outside the tokens.
 *  - `region`: a component is a fragment, not a page; "all content in landmarks" is a page-level rule, and the page
 *    tests (`pages.a11y.test.tsx`, `nav.smoke.test.tsx`) assert the `main` landmark and the heading directly.
 * Everything else axe ships for the WCAG 2.x A/AA tags and its best-practice set stays on. Run on `document`, axe also
 * applies its page-level rules (document title, `lang`, one `main`, a level-one heading).
 */
const OPTIONS: axe.RunOptions = {
  runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] },
  rules: { "color-contrast": { enabled: false }, region: { enabled: false } },
};

export async function a11yViolations(root: Element | Document): Promise<Result[]> {
  const results: AxeResults = await axe.run(root as axe.ElementContext, OPTIONS);
  return results.violations;
}

/** One line per violation: rule id, impact, the offending markup. Shown in the failure message. */
export function describeViolations(violations: Result[]): string {
  return violations
    .map((v) => `${v.id} (${v.impact ?? "n/a"}): ${v.help}\n${v.nodes.map((n) => `    ${n.html}`).join("\n")}`)
    .join("\n");
}
