import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The route and endpoint TABLES (REPORT_ROUTES, config.ts's API path and dev port maps) are module-level
 * constants: they are evaluated once, when the module is first imported. A test that imports them statically
 * therefore checks the copy built before the test ran, and a mutation tool that switches a literal on per
 * test (StrykerJS) never reaches it: every such mutant survived the weekly full run although config.test.ts
 * asserts the exact URLs. These tests re-import the modules fresh (vi.resetModules + dynamic import), so the
 * tables are built inside the test and a wrong literal fails here.
 */
beforeEach(() => {
  vi.resetModules();
});

/** `orderManagement` -> `order-management`: the context's repo name, which Kong routes as /api/<name>. */
const kebab = (key: string) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

describe("config.ts tables, evaluated in the test", () => {
  it("every OLTP base is <origin>/api/<context repo name>", async () => {
    const { resolveServiceBaseUrls } = await import("./config");
    const urls = resolveServiceBaseUrls({ apiOrigin: "https://kong.example:8443" }, true);
    expect(Object.keys(urls)).toHaveLength(6);
    for (const [key, url] of Object.entries(urls)) {
      expect(url).toBe(`https://kong.example:8443/api/${kebab(key)}`);
    }
  });

  it("every reports base is <origin>/api/<context repo name> (Kong adds the /reports route)", async () => {
    const { resolveReportsBaseUrls } = await import("./config");
    const urls = resolveReportsBaseUrls({ apiOrigin: "http://localhost:8000" }, true);
    expect(Object.keys(urls)).toHaveLength(17);
    for (const [key, url] of Object.entries(urls)) {
      expect(url).toBe(`http://localhost:8000/api/${kebab(key)}`);
    }
  });

  it("the BFF is the ops agent under the same origin", async () => {
    const { resolveBffBaseUrl } = await import("./config");
    expect(resolveBffBaseUrl({ apiOrigin: "http://localhost:8000" }, true)).toBe(
      "http://localhost:8000/api/warehouse-ops-agent",
    );
  });

  it("dev ports mirror e2e-tests/env.sh (OLTP 8081-8086, reports 8101-8116, then workforce-scheduling's 8136)", async () => {
    const { resolveServiceBaseUrls, resolveReportsBaseUrls } = await import("./config");
    expect(resolveServiceBaseUrls({}, false)).toEqual({
      orderManagement: "http://localhost:8086",
      inventoryStorage: "http://localhost:8082",
      wesWorkPlanning: "http://localhost:8083",
      fulfillmentExecution: "http://localhost:8084",
      workforceManagement: "http://localhost:8085",
      facilityLayout: "http://localhost:8081",
    });
    const ports = Object.values(resolveReportsBaseUrls({}, false)).map((u) => Number(new URL(u).port));
    expect([...ports].sort((a, b) => a - b)).toEqual([...Array.from({ length: 16 }, (_, i) => 8101 + i), 8136]);
  });

  it("a production build without a runtime origin refuses to start, naming the missing setting", async () => {
    const { resolveServiceBaseUrls, resolveReportsBaseUrls, resolveBffBaseUrl } = await import("./config");
    const missing = "window.__WAREHOUSE_CONFIG__.apiOrigin is required in production";
    expect(() => resolveServiceBaseUrls({}, true)).toThrow(missing);
    expect(() => resolveReportsBaseUrls({ apiOrigin: "" }, true)).toThrow(missing);
    expect(() => resolveBffBaseUrl({}, true)).toThrow(missing);
  });
});

describe("REPORT_ROUTES, evaluated in the test", () => {
  it("every route slug is its context's repo name (or <context>-<report> for a context's further reports), unique", async () => {
    const { REPORT_ROUTES } = await import("./features/context-reports/registry");
    expect(REPORT_ROUTES.length).toBeGreaterThanOrEqual(21);
    const slugs = REPORT_ROUTES.map((r) => r.path);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const { path, config } of REPORT_ROUTES) {
      expect(path).toMatch(/^[a-z]+(-[a-z]+)*$/);
      expect(path === config.contextId || path.startsWith(`${config.contextId}-`)).toBe(true);
    }
    // each context's FIRST report sits at the bare repo name, the ones after it carry a suffix
    const contexts = new Set(REPORT_ROUTES.map((r) => r.config.contextId));
    for (const ctx of contexts) expect(slugs).toContain(ctx);
  });
});
