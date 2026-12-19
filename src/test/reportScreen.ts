import { expect } from "vitest";
import { screen, waitFor } from "@testing-library/react";

/**
 * Resolves once a ContextReportScreen has its report body (or its error card): the "Loading…" card is on screen
 * from the first render and leaves only when the report request settles.
 *
 * Waiting for the screen's title instead is a race that usually goes the right way: the title is part of the
 * first render, so such a wait returns at once and the test then reads data that has not arrived yet.
 */
export async function reportSettled(): Promise<void> {
  expect(screen.getByText("Loading…")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText("Loading…")).not.toBeInTheDocument());
}
