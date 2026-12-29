import { describe, expect, it } from "vitest";
import { iframeReportState } from "../src/core/heartbeat";

describe("iframeReportState", () => {
  it("is idle when the cart overlay is closed", () => {
    expect(iframeReportState(false, 1000, 1500, 2000)).toBe("idle");
  });

  it("is ok when the iframe heartbeat is newer than the cart open time", () => {
    expect(iframeReportState(true, 1000, 1200, 3000)).toBe("ok");
  });

  it("waits during the first 10 seconds without a heartbeat", () => {
    expect(iframeReportState(true, 1000, null, 9000)).toBe("waiting");
  });

  it("is missing after 10 seconds without a fresh heartbeat", () => {
    expect(iframeReportState(true, 1000, 500, 11_000)).toBe("missing");
  });
});
