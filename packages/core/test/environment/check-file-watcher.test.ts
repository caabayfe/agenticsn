import { describe, expect, it } from "bun:test";
import { checkFileWatcher } from "@snagentic/core";

describe("doctor on git's file watcher", () => {
  it("warns, with what to do, only when it does not start", async () => {
    const check = (state: "off" | "answers" | "fails") =>
      checkFileWatcher({ fileWatcher: async () => state }, "/w");
    expect(await check("answers")).toMatchObject({ status: "ok", hint: null });
    expect(await check("off")).toMatchObject({ status: "ok", hint: null });
    const failing = await check("fails");
    expect(failing.status).toBe("warn");
    expect(failing.hint).toContain("git config core.fsmonitor false");
  });
});
