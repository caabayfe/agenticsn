import { describe, expect, it } from "bun:test";
import {
  launcherOf,
  ownCommand,
  startInBackground,
} from "../../../src/adapters/console/background-console";

const program = (script: string) => [process.execPath, "-e", script];

describe("starting the console as a process of its own (ADR-0090)", () => {
  it("runs snagentic again with what was typed, in the foreground of its own session", () => {
    const command = ownCommand(["--workspace", "/w", "ui", "--port", "4170"]);
    expect(command[0]).toBe(process.execPath);
    expect(command.slice(-5)).toEqual(["/w", "ui", "--port", "4170", "--foreground"]);
  });

  it("hands on what the console says of its beginning", async () => {
    const said = { kind: "started", url: "http://127.0.0.1:1/?token=a", opened: true } as const;
    expect(await startInBackground(program(`process.send(${JSON.stringify(said)})`))).toEqual(said);
  });

  it("says so when it ends without a word, or says something else", async () => {
    expect(await startInBackground(program("process.exit(3)"))).toEqual({ kind: "silent" });
    expect(await startInBackground(program('process.send("hello")'))).toEqual({ kind: "silent" });
  });

  it("speaks to a launcher only when one started it", () => {
    const heard: unknown[] = [];
    launcherOf((said) => heard.push(said))?.({ kind: "silent" });
    expect(heard).toEqual([{ kind: "silent" }]);
  });
});
