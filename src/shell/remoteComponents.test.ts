import { describe, expect, it } from "vitest";
import { remoteComponent } from "./remoteComponents";
import { REMOTES } from "../remotes-manifest";

describe("remoteComponent", () => {
  it("returns the lazy component of every manifest remote", () => {
    for (const r of REMOTES) expect(remoteComponent(r.name)).toBeTruthy();
  });

  it("fails fast on a name nobody registered, saying how to fix it", () => {
    expect(() => remoteComponent("typo_mfe")).toThrow(
      new Error(
        'No lazy component registered for remote "typo_mfe". ' +
          'Add a static import("<name>/App") to src/shell/remoteComponents.ts.',
      ),
    );
  });
});
