import { expect } from "vitest";

/**
 * What axe cannot decide in jsdom (it reports `landmark-one-main` and `page-has-heading-one` as "needs review" there,
 * having no layout to judge visibility): the page has exactly one `main` landmark and at least one heading. A screen
 * of its own (not a card inside the shell, like "Page not found" or an unavailable remote) also names itself with a
 * level-one heading: pass `h1` to require the exact text.
 */
export function expectPageStructure(h1?: string): void {
  expect(document.querySelectorAll("main, [role=main]"), "main landmarks").toHaveLength(1);
  expect(document.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]").length, "headings").toBeGreaterThan(0);
  if (h1 !== undefined) {
    expect([...document.querySelectorAll("h1")].map((h) => h.textContent), "level-one headings").toEqual([h1]);
  }
}
