import { describe, expect, it } from "vitest";
import { formatRate, ofTotal } from "./rate";

describe("formatRate", () => {
  it("shows a rate as a percent with at most one decimal", () => {
    expect(formatRate(0.8)).toBe("80%");
    expect(formatRate(0.075)).toBe("7.5%");
    expect(formatRate(0.3333333333333333)).toBe("33.3%");
    expect(formatRate(1)).toBe("100%");
  });

  it("shows a real zero as 0% and a missing rate (a zero denominator) as the dash, never as 0%", () => {
    expect(formatRate(0)).toBe("0%");
    expect(formatRate(null)).toBe("—");
  });
});

describe("ofTotal", () => {
  it("writes the part against the whole it is a share of", () => {
    expect(ofTotal(24, 30)).toBe("24 of 30");
    expect(ofTotal(1234, 5000)).toBe("1,234 of 5,000");
    expect(ofTotal(0, 0)).toBe("0 of 0");
  });
});
