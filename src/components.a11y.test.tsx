import { lazy, type ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ExceptionRow } from "./features/floor/ExceptionRow";
import { LiveIndicator } from "./features/floor/LiveIndicator";
import { PathCard } from "./features/floor/PathCard";
import { NotFoundScreen } from "./features/not-found/NotFoundScreen";
import { RemoteBoundary } from "./shell/RemoteBoundary";
import { RouterLink } from "./shell/RouterLink";
import { a11yViolations, describeViolations } from "./test/a11y";
import { allowConsoleError } from "./test/strictConsole";
import { DAILY_BRIEF } from "./test/fixtures";

vi.setConfig({ testTimeout: 30_000 });

/** The shell's own components, in every state a screen can put them in (the screens' pages are in pages.a11y.test.tsx). */

async function expectAccessible(ui: ReactElement): Promise<void> {
  const { container, unmount } = render(<MemoryRouter>{ui}</MemoryRouter>);
  const violations = await a11yViolations(container);
  unmount();
  expect(violations, describeViolations(violations)).toEqual([]);
}

const [critical, info] = DAILY_BRIEF.openExceptions;
const [alarmed, noSignal] = DAILY_BRIEF.sites[0]!.paths;

describe("the oracle itself", () => {
  it.each([
    ["a button with no name", "<button type='button'></button>", "button-name"],
    ["a link with no text", "<a href='/x'></a>", "link-name"],
    ["a toggle that names no state", "<div role='button' tabindex='0' aria-expanded='maybe'>Evidence</div>", "aria-valid-attr-value"],
  ])("reports %s", async (_name, html, rule) => {
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    const ids = (await a11yViolations(host)).map((v) => v.id);
    host.remove();
    expect(ids).toContain(rule);
  });
});

describe("shell components (axe)", () => {
  it("ExceptionRow: with evidence, with none", async () => {
    await expectAccessible(
      <ul>
        <ExceptionRow exception={critical!} />
        <ExceptionRow exception={info!} />
      </ul>,
    );
  });

  it("ExceptionRow: evidence expanded", async () => {
    const { container, unmount } = render(
      <ul>
        <ExceptionRow exception={critical!} />
      </ul>,
    );
    await userEvent.click(screen.getByRole("button", { name: /Evidence/ }));
    expect(screen.getByRole("button", { name: "Hide evidence" })).toHaveAttribute("aria-expanded", "true");
    const violations = await a11yViolations(container);
    unmount();
    expect(violations, describeViolations(violations)).toEqual([]);
  });

  it("PathCard: alarmed, and with upstreams that did not answer", async () => {
    await expectAccessible(
      <>
        <PathCard siteCode="WH1" path={alarmed!} />
        <PathCard siteCode="WH1" path={noSignal!} />
      </>,
    );
  });

  it("LiveIndicator: updating, fresh, stale", async () => {
    await expectAccessible(
      <>
        <LiveIndicator stale={false} lastUpdatedAt={null} onRefresh={() => undefined} />
        <LiveIndicator stale={false} lastUpdatedAt={Date.now() - 4000} onRefresh={() => undefined} />
        <LiveIndicator stale lastUpdatedAt={Date.now() - 90_000} onRefresh={() => undefined} />
      </>,
    );
  });

  it("RouterLink: internal and external", async () => {
    await expectAccessible(
      <>
        <RouterLink href="/contexts">Contexts</RouterLink>
        <RouterLink href="https://example.com/docs">Docs</RouterLink>
      </>,
    );
  });

  it("NotFoundScreen", async () => {
    await expectAccessible(<NotFoundScreen />);
  });

  it("RemoteBoundary: skeleton while the remote loads", async () => {
    const Pending = lazy(() => new Promise<never>(() => undefined));
    await expectAccessible(<RemoteBoundary label="Capacity Planning" component={Pending} />);
  });

  it("RemoteBoundary: the remote is down", async () => {
    allowConsoleError(/remote down/);
    const Broken = () => {
      throw new Error("remote down");
    };
    await expectAccessible(<RemoteBoundary label="Capacity Planning" component={Broken} />);
  });
});
