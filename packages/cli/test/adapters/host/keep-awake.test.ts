import { describe, expect, it } from "bun:test";
import { awakeCommand, keepAwake, keepAwakeWith } from "../../../src/adapters/host/keep-awake";

describe("keeping the computer awake (ADR-0079)", () => {
  it("ends with snagentic, however snagentic ends", () => {
    expect(awakeCommand("darwin", 42)).toEqual(["caffeinate", "-i", "-s", "-w", "42"]);
    expect(awakeCommand("linux", 42)).toContain("--pid=42");
  });

  it("holds until it is released", () => {
    const seen: string[] = [];
    const hold = keepAwakeWith("darwin", (command) => {
      seen.push(command[0] ?? "");
      return { kill: () => seen.push("released") };
    });
    const awake = hold();
    expect(awake.held).toBe(true);
    awake.release();
    expect(seen).toEqual(["caffeinate", "released"]);
  });

  // The real command, where this computer has it; a runner without it is told so.
  it("starts the computer's own command and ends it", () => {
    const awake = keepAwake();
    expect(typeof awake.held).toBe("boolean");
    if (process.platform === "darwin") expect(awake.held).toBe(true);
    awake.release();
  });

  it("says it cannot, where it knows no command or the command is not there", () => {
    const missing = () => {
      throw new Error("not found");
    };
    for (const awake of [keepAwakeWith("win32")(), keepAwakeWith("linux", missing)()]) {
      expect(awake.held).toBe(false);
      awake.release();
    }
  });
});
