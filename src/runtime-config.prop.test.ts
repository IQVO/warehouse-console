import { afterEach, describe, expect, vi } from "vitest";
import { it } from "@fast-check/vitest";
import * as fc from "fast-check";
import { loadRuntimeConfig, validateRuntimeConfig } from "./runtime-config";
import { fcParams, PROP_TIMEOUT_MS } from "./test/fc";

const params = fcParams();
// Properties scale with FC_RUNS (nightly: 50000), so the default 5s test timeout cannot apply.
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });

afterEach(() => {
  delete window.__WAREHOUSE_CONFIG__;
});

/** A hostname the WHATWG URL parser keeps verbatim: lowercase labels. */
const host = fc
  .array(fc.stringMatching(/^[a-z][a-z0-9]{0,8}$/), { minLength: 1, maxLength: 3 })
  .map((labels) => labels.join("."));
const origin = fc
  .record({
    scheme: fc.constantFrom("http", "https"),
    host,
    port: fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }),
  })
  .map(({ scheme, host: h, port }) => ({
    scheme,
    host: h,
    port,
    text: `${scheme}://${h}${port === undefined ? "" : `:${port}`}`,
  }));

/** Run the validator and return either its result or the thrown value. */
function attempt(input: unknown): { ok: true; value: { apiOrigin: string } } | { ok: false; error: unknown } {
  try {
    return { ok: true, value: validateRuntimeConfig(input) };
  } catch (error) {
    return { ok: false, error };
  }
}

describe("validateRuntimeConfig", () => {
  it.prop([fc.anything()], params)(
    "never throws anything but an Error, whatever config.json contained",
    (input) => {
      const r = attempt(input);
      if (!r.ok) expect(r.error).toBeInstanceOf(Error);
    },
  );

  it.prop([fc.jsonValue()], params)("a JSON document is accepted only as an http(s) bare origin", (input) => {
    const r = attempt(input);
    if (!r.ok) return;
    const out = new URL(r.value.apiOrigin);
    expect(["http:", "https:"]).toContain(out.protocol);
    expect(out.origin).toBe(r.value.apiOrigin);
  });

  it.prop([origin, fc.constantFrom("", "/")], params)(
    "a bare origin (with or without the root slash) is accepted and normalised to URL.origin",
    (o, slash) => {
      const r = attempt({ apiOrigin: o.text + slash });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.value.apiOrigin).toBe(new URL(o.text).origin);
    },
  );

  it.prop([origin], params)("validation is idempotent: a validated origin validates to itself", (o) => {
    const once = validateRuntimeConfig({ apiOrigin: o.text });
    expect(validateRuntimeConfig(once)).toEqual(once);
  });

  it.prop([origin, fc.stringMatching(/^[a-z0-9]{1,8}$/)], params)(
    "an origin carrying a path, query, fragment or credentials is rejected, never trimmed",
    (o, seg) => {
      const decorated = [
        `${o.text}/${seg}`,
        `${o.text}/?${seg}=1`,
        `${o.text}/#${seg}`,
        `${o.scheme}://${seg}:${seg}@${o.host}`,
        `${o.scheme}://${seg}@${o.host}`,
      ];
      for (const apiOrigin of decorated) {
        expect(attempt({ apiOrigin }).ok, apiOrigin).toBe(false);
      }
    },
  );

  it.prop(
    [fc.constantFrom("ftp", "ws", "wss", "file", "javascript", "data", "mailto"), host],
    params,
  )("a non-HTTP scheme is rejected", (scheme, h) => {
    expect(attempt({ apiOrigin: `${scheme}://${h}` }).ok).toBe(false);
  });

  it.prop([fc.oneof(fc.constant(undefined), fc.integer(), fc.boolean(), fc.array(fc.string()), fc.constant(null))], params)(
    "a non-string apiOrigin is rejected",
    (apiOrigin) => {
      expect(attempt({ apiOrigin }).ok).toBe(false);
    },
  );
});

describe("loadRuntimeConfig", () => {
  const response = (body: string, init: { status?: number; contentType?: string | null }) =>
    new Response(body, {
      status: init.status ?? 200,
      headers: init.contentType === null ? {} : { "content-type": init.contentType ?? "application/json" },
    });

  it.prop([origin], params)("publishes exactly what validateRuntimeConfig returned", async (o) => {
    const fetchConfig = async () => response(JSON.stringify({ apiOrigin: `${o.text}/` }), {});
    const config = await loadRuntimeConfig(fetchConfig as typeof fetch);
    expect(config).toEqual(validateRuntimeConfig({ apiOrigin: o.text }));
    expect(window.__WAREHOUSE_CONFIG__).toBe(config);
  });

  it.prop(
    [
      fc.oneof(
        fc.record({ status: fc.integer({ min: 300, max: 599 }), contentType: fc.constant("application/json") }),
        fc.record({
          status: fc.constant(200),
          contentType: fc.oneof(
            fc.constant<string | null>(null),
            fc.constantFrom("text/html", "text/plain", "application/octet-stream"),
          ),
        }),
      ),
      // A VALID config body: the status / content type alone must be what rejects it.
      origin.map((o) => ({ apiOrigin: o.text })),
    ],
    params,
  )("a non-OK status or a non-JSON content type rejects and publishes nothing", async (init, body) => {
    const fetchConfig = async () => response(JSON.stringify(body), init);
    await expect(loadRuntimeConfig(fetchConfig as typeof fetch)).rejects.toBeInstanceOf(Error);
    expect(window.__WAREHOUSE_CONFIG__).toBeUndefined();
  });

  it.prop([fc.oneof(fc.jsonValue(), origin.map((o) => ({ apiOrigin: o.text })))], params)(
    "a JSON 200 either publishes a valid config or rejects with an Error and publishes nothing",
    async (body) => {
      const fetchConfig = async () => response(JSON.stringify(body), {});
      const valid = attempt(body);
      if (valid.ok) {
        await expect(loadRuntimeConfig(fetchConfig as typeof fetch)).resolves.toEqual(valid.value);
        expect(window.__WAREHOUSE_CONFIG__).toEqual(valid.value);
      } else {
        await expect(loadRuntimeConfig(fetchConfig as typeof fetch)).rejects.toBeInstanceOf(Error);
        expect(window.__WAREHOUSE_CONFIG__).toBeUndefined();
      }
    },
  );
});
