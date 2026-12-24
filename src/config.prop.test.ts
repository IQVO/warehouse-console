import { describe, expect, vi } from "vitest";
import { it } from "@fast-check/vitest";
import * as fc from "fast-check";
import { resolveBffBaseUrl, resolveReportsBaseUrls, resolveServiceBaseUrls } from "./config";
import { fcParams, PROP_TIMEOUT_MS } from "./test/fc";

const params = fcParams();
// Properties scale with FC_RUNS (nightly: 50000), so the default 5s test timeout cannot apply.
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });
const MISSING = "window.__WAREHOUSE_CONFIG__.apiOrigin is required in production";

/** What validateRuntimeConfig emits: scheme://host[:port], no trailing slash. */
const origin = fc
  .tuple(
    fc.constantFrom("http", "https"),
    fc.stringMatching(/^[a-z][a-z0-9.-]{0,15}$/),
    fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }),
  )
  .map(([s, h, p]) => `${s}://${h}${p === undefined ? "" : `:${p}`}`);
const slashes = fc.stringMatching(/^\/{0,5}$/);
/** The three states a missing origin can be in. */
const absentConfig = fc.constantFrom<{ apiOrigin?: string }>({}, { apiOrigin: undefined }, { apiOrigin: "" });

describe("resolve*BaseUrls / resolveBffBaseUrl", () => {
  it.prop([origin, slashes, fc.boolean()], params)(
    "every URL is <origin>/api/<context>: starts at the origin, no double slash, trailing slashes of the origin are irrelevant",
    (o, trailing, prod) => {
      for (const resolve of [resolveServiceBaseUrls, resolveReportsBaseUrls]) {
        const withSlashes = resolve({ apiOrigin: o + trailing }, prod);
        const clean = resolve({ apiOrigin: o }, prod);
        expect(withSlashes).toEqual(clean);
        for (const url of Object.values(clean)) {
          expect(url.startsWith(`${o}/api/`)).toBe(true);
          expect(url.slice(o.length + 1)).not.toContain("//");
          expect(url.endsWith("/")).toBe(false);
        }
      }
      expect(resolveBffBaseUrl({ apiOrigin: o + trailing }, prod)).toBe(`${o}/api/warehouse-ops-agent`);
    },
  );

  it.prop([origin, fc.boolean()], params)(
    "a configured origin and the dev fallback expose the same context keys, and no two contexts share a URL",
    (o, prod) => {
      for (const resolve of [resolveServiceBaseUrls, resolveReportsBaseUrls]) {
        const configured = resolve({ apiOrigin: o }, prod);
        const dev = resolve({}, false);
        expect(Object.keys(configured).sort()).toEqual(Object.keys(dev).sort());
        for (const urls of [configured, dev]) {
          const values = Object.values(urls);
          expect(new Set(values).size).toBe(values.length);
        }
      }
    },
  );

  it.prop([absentConfig], params)(
    "production without an origin refuses to start; development falls back to localhost and never throws",
    (cfg) => {
      for (const resolve of [resolveServiceBaseUrls, resolveReportsBaseUrls, resolveBffBaseUrl]) {
        expect(() => resolve(cfg, true)).toThrow(MISSING);
        const dev = resolve(cfg, false);
        const urls = typeof dev === "string" ? [dev] : Object.values(dev);
        for (const url of urls) expect(url.startsWith("http://localhost:")).toBe(true);
      }
    },
  );

  it.prop([slashes], params)("an origin of nothing but slashes counts as absent (same as no origin)", (s) => {
    fc.pre(s.length > 0);
    expect(() => resolveServiceBaseUrls({ apiOrigin: s }, true)).toThrow(MISSING);
    expect(resolveServiceBaseUrls({ apiOrigin: s }, false)).toEqual(resolveServiceBaseUrls({}, false));
  });

  it.prop([fc.string(), fc.boolean()], params)(
    "arbitrary apiOrigin text: either throws the one documented error or yields <stripped>/api/... URLs",
    (text, prod) => {
      let urls: Readonly<Record<string, string>>;
      try {
        urls = { ...resolveReportsBaseUrls({ apiOrigin: text }, prod) };
      } catch (e) {
        expect(e).toEqual(new Error(MISSING));
        expect(text.replace(/\/+$/, "")).toBe("");
        return;
      }
      const stripped = text.replace(/\/+$/, "");
      if (stripped === "") return; // dev fallback
      for (const url of Object.values(urls)) expect(url.startsWith(`${stripped}/api/`)).toBe(true);
    },
  );
});
