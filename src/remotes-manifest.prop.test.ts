import { describe, expect, vi } from "vitest";
import { it } from "@fast-check/vitest";
import * as fc from "fast-check";
import { federationRemotes, REMOTES, REMOTE_ROUTE_PREFIXES } from "./remotes-manifest";
import { fcParams, PROP_TIMEOUT_MS } from "./test/fc";

const params = fcParams();
// Properties scale with FC_RUNS (nightly: 50000), so the default 5s test timeout cannot apply.
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });

describe("federationRemotes", () => {
  it.prop([fc.boolean()], params)("one entry per manifest remote, keyed by name, with the container name when it differs", (isBuild) => {
    const map = federationRemotes(isBuild);
    expect(Object.keys(map)).toEqual(REMOTES.map((r) => r.name));
    for (const r of REMOTES) {
      expect(map[r.name]).toMatchObject({ type: "module", name: r.container ?? r.name });
    }
  });

  it.prop([fc.boolean(), fc.nat({ max: REMOTES.length - 1 })], params)(
    "build entries address the web gateway path, dev entries the remote's own port; never the other's",
    (isBuild, i) => {
      const r = REMOTES[i];
      const entry = federationRemotes(isBuild)[r.name].entry;
      if (isBuild) {
        expect(entry).toBe(`/mfes/${r.path}/remoteEntry.js`);
        expect(entry).not.toContain("localhost");
      } else {
        expect(entry).toBe(`http://localhost:${r.port}/remoteEntry.js`);
      }
    },
  );

  it.prop([fc.boolean()], params)("is pure: a fresh object each call, equal content", (isBuild) => {
    const a = federationRemotes(isBuild);
    const b = federationRemotes(isBuild);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });

  it.prop([fc.constantFrom("name", "path", "port", "route")], params)(
    "the manifest has no two remotes sharing a name, path, port or route (a collision silently shadows one)",
    (field) => {
      const values = REMOTES.map((r) => r[field]);
      expect(new Set(values).size).toBe(values.length);
    },
  );

  it.prop([fc.nat({ max: REMOTES.length - 1 })], params)(
    "every route prefix is an absolute single-segment path and is exposed in REMOTE_ROUTE_PREFIXES",
    (i) => {
      const r = REMOTES[i];
      expect(r.route).toMatch(/^\/[a-z0-9-]+$/);
      expect(REMOTE_ROUTE_PREFIXES).toContain(r.route);
    },
  );
});
