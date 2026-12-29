import { describe, expect, it } from "bun:test";
import { noticeCommand, notify } from "../../../src/adapters/host/notify";

const NOTICE = { title: "snagentic", text: '“Install” (dev) is done. " & do shell script "x' };

describe("the computer's own notification (ADR-0090)", () => {
  it("gives the texts as arguments, never as part of a script", () => {
    const mac = noticeCommand("darwin", NOTICE);
    expect(mac[0]).toBe("osascript");
    expect(mac.slice(-2)).toEqual([NOTICE.title, NOTICE.text]);
    expect(mac.slice(0, -2).join(" ")).not.toContain("Install");
    expect(noticeCommand("linux", NOTICE)).toEqual([
      "notify-send",
      "--app-name=snagentic",
      NOTICE.title,
      NOTICE.text,
    ]);
    expect(noticeCommand("win32", NOTICE).join(" ")).not.toContain("Install");
  });

  it("costs nothing where the computer has no such command", () => {
    const shown: string[][] = [];
    notify(NOTICE, "linux", (command) => shown.push(command));
    expect(shown).toHaveLength(1);
    const missing = () => {
      throw new Error("no notify-send");
    };
    expect(() => notify(NOTICE, "linux", missing)).not.toThrow();
    // Really started: Linux's command, which most computers that run this test do not have.
    expect(() => notify(NOTICE, "linux")).not.toThrow();
  });
});
