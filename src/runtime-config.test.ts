import { afterEach, describe, expect, it, vi } from "vitest";
import { loadRuntimeConfig, validateRuntimeConfig } from "./runtime-config";

afterEach(() => {
  delete window.__WAREHOUSE_CONFIG__;
});

describe("validateRuntimeConfig", () => {
  it("accepts an HTTP API origin and normalizes the trailing slash", () => {
    expect(validateRuntimeConfig({ apiOrigin: "http://localhost:8000/" })).toEqual({
      apiOrigin: "http://localhost:8000",
    });
  });

  it("accepts an HTTPS API origin", () => {
    expect(validateRuntimeConfig({ apiOrigin: "https://api.example.test" })).toEqual({
      apiOrigin: "https://api.example.test",
    });
  });

  // The message is the operator's only clue when the console refuses to start: each rejection names its reason.
  const notObject = "Runtime configuration must be an object";
  const notString = "Runtime configuration apiOrigin must be a non-empty string";
  const notAbsolute = "Runtime configuration apiOrigin must be an absolute URL";
  const notHttp = "Runtime configuration apiOrigin must use HTTP or HTTPS";
  const notOrigin = "Runtime configuration apiOrigin must contain only an origin";
  it.each([
    ["a non-object", "nope", notObject],
    ["null", null, notObject],
    ["a number", 8000, notObject],
    ["a missing apiOrigin", {}, notString],
    ["an empty apiOrigin", { apiOrigin: "" }, notString],
    ["a blank apiOrigin", { apiOrigin: "   " }, notString],
    ["a non-string apiOrigin", { apiOrigin: 8000 }, notString],
    ["a relative apiOrigin", { apiOrigin: "/api" }, notAbsolute],
    ["a non-HTTP scheme", { apiOrigin: "ftp://api.example.test" }, notHttp],
    ["an origin carrying a path", { apiOrigin: "http://localhost:8000/api" }, notOrigin],
    ["an origin carrying credentials", { apiOrigin: "http://u:***@localhost:8000" }, notOrigin],
    ["an origin carrying only a password", { apiOrigin: "http://:secret@localhost:8000" }, notOrigin],
    ["an origin carrying a query", { apiOrigin: "http://localhost:8000/?a=1" }, notOrigin],
    ["an origin carrying a fragment", { apiOrigin: "http://localhost:8000/#x" }, notOrigin],
  ])("rejects %s, saying why", (_label, value, message) => {
    expect(() => validateRuntimeConfig(value)).toThrow(new Error(message));
  });
});

describe("loadRuntimeConfig", () => {
  it("fetches config.json without caching and publishes the validated contract", async () => {
    const fetchConfig = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ apiOrigin: "https://api.example.test/" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(loadRuntimeConfig(fetchConfig)).resolves.toEqual({
      apiOrigin: "https://api.example.test",
    });
    expect(fetchConfig).toHaveBeenCalledWith("/config.json", { cache: "no-store" });
    expect(window.__WAREHOUSE_CONFIG__).toEqual({
      apiOrigin: "https://api.example.test",
    });
  });

  // The console is served by nginx with an SPA fallback: a missing /config.json
  // returns index.html with a 200, not a 404. Without an explicit ok/content
  // check the app would try to JSON.parse HTML and fail with a confusing
  // syntax error instead of naming the real problem.
  it("rejects an unsuccessful config response without publishing it", async () => {
    const fetchConfig = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ apiOrigin: "https://api.example.test" }), {
        status: 503,
      }),
    );

    await expect(loadRuntimeConfig(fetchConfig)).rejects.toThrow(
      "Unable to load runtime configuration (HTTP 503)",
    );
    expect(window.__WAREHOUSE_CONFIG__).toBeUndefined();
  });

  it("rejects a config response that is not JSON without publishing it", async () => {
    const fetchConfig = vi.fn().mockResolvedValue(
      new Response("<!doctype html><title>console</title>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    );

    await expect(loadRuntimeConfig(fetchConfig)).rejects.toThrow(
      new Error(
        'Runtime configuration must be JSON, received "text/html" ' +
          "— /config.json is probably missing and nginx served the SPA fallback",
      ),
    );
    expect(window.__WAREHOUSE_CONFIG__).toBeUndefined();
  });

  it("names a missing content type as such", async () => {
    const res = new Response("{}", { status: 200 });
    res.headers.delete("content-type");
    await expect(loadRuntimeConfig(vi.fn().mockResolvedValue(res))).rejects.toThrow(
      'Runtime configuration must be JSON, received "no content type" ',
    );
  });
});
