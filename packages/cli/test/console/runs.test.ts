import { describe, expect, it } from "bun:test";
import { z } from "zod";
import type { Notice } from "../../src/console/notices";
import { createRuns, type RunEvent, type Runs } from "../../src/console/runs";
import { defineUseCase, type UseCase } from "../../src/registry/use-case";
import { echoUseCase, FAKE_CONTEXT, progressUseCase, waitForCancelUseCase } from "../support/fakes";

// A use case that asks for a secret, as auth login does, and says only how long it was.
const secretUseCase = (before: (signal: AbortSignal) => Promise<void> = async () => {}): UseCase =>
  defineUseCase({
    group: "auth",
    name: "login",
    description: "Ask for a secret.",
    input: z.object({ instance: z.string() }),
    output: z.object({ length: z.number() }),
    // No workspace in the fake context: nothing to lock.
    flags: {
      readOnly: false,
      destructive: false,
      requiresDevelopmentInstance: false,
      lock: "none",
    },
    mcp: false,
    async handle(input, context, run) {
      await before(run.signal);
      const secret = await context.secrets.read(`password for ${input.instance}: `);
      return { length: secret.length };
    },
    render: (output) => `stored a secret of ${output.length} characters`,
    exitCode: () => 0,
  });

function runsOf(...useCases: UseCase[]): Runs {
  let next = 0;
  return createRuns(useCases, FAKE_CONTEXT, {
    newId: () => {
      next += 1;
      return `run-${next}`;
    },
    keep: 2,
  });
}

async function all(runs: Runs, id: string, from = 0): Promise<RunEvent[]> {
  const events: RunEvent[] = [];
  const following = runs.follow(id, from);
  if (following === null) throw new Error(`no run ${id}`);
  for await (const event of following) events.push(event);
  return events;
}

describe("the console's runs (ADR-0071)", () => {
  it("runs a use case through the registry's one path, and ends with its output", async () => {
    const runs = runsOf(echoUseCase());
    const id = runs.start("echo-text", { message: "hi", times: 2 });
    expect(id).toBe("run-1");
    expect(await all(runs, "run-1")).toEqual([
      { type: "result", output: { echoed: "hi hi" }, text: "echo: hi hi", exitCode: 0 },
    ]);
  });

  it("names a use case by its group and name, and knows no other", () => {
    const runs = runsOf(secretUseCase());
    expect(runs.start("login", { instance: "dev" })).toBeNull();
    expect(runs.start("nope", {})).toBeNull();
    expect(runs.start("auth login", { instance: "dev" })).toBe("run-1");
  });

  it("gives a run's progress as it happens, then its output", async () => {
    const runs = runsOf(progressUseCase());
    runs.start("progress-steps", { message: "x" });
    expect(await all(runs, "run-1")).toEqual([
      { type: "progress", message: "reading catalog", completed: 1, total: 2 },
      { type: "progress", message: "writing records", completed: 2, total: 2 },
      { type: "result", output: { echoed: "done" }, text: "echo: done", exitCode: 0 },
    ]);
  });

  it("gives a page that reconnects the events it has not seen", async () => {
    const runs = runsOf(progressUseCase());
    runs.start("progress-steps", { message: "x" });
    await all(runs, "run-1");
    expect((await all(runs, "run-1", 2)).map((e) => e.type)).toEqual(["result"]);
  });

  it("gives an expected error its code and hint, and an unexpected one no detail", async () => {
    const runs = runsOf(echoUseCase());
    runs.start("echo-text", { message: "stale" });
    expect(await all(runs, "run-1")).toEqual([
      {
        type: "error",
        code: "stale-mirror",
        message: "mirror is stale",
        hint: "run: snagentic pull",
        exitCode: 3,
      },
    ]);
    runs.start("echo-text", {});
    expect((await all(runs, "run-2"))[0]).toMatchObject({ type: "error", code: "invalid-input" });
    runs.start("echo-text", { message: "crash" });
    expect((await all(runs, "run-3"))[0]).toMatchObject({ type: "error", code: "unexpected" });
  });

  it("passes a secret to the run that asked, and keeps it out of the events", async () => {
    const runs = runsOf(secretUseCase());
    runs.start("auth login", { instance: "dev" });
    const following = runs.follow("run-1");
    if (following === null) throw new Error("no run");
    expect((await following.next()).value).toEqual({
      type: "secret",
      prompt: "password for dev: ",
    });
    expect(runs.answer("run-1", "hunter2-secret")).toBe(true);
    const rest: RunEvent[] = [];
    for await (const event of following) rest.push(event);
    expect(rest).toEqual([
      {
        type: "result",
        output: { length: 14 },
        text: "stored a secret of 14 characters",
        exitCode: 0,
      },
    ]);
    expect(JSON.stringify(await all(runs, "run-1"))).not.toContain("hunter2");
  });

  it("takes a secret only for a run that waits for one", async () => {
    const runs = runsOf(secretUseCase(), echoUseCase());
    expect(runs.answer("run-9", "x")).toBe(false);
    runs.start("echo-text", { message: "hi" });
    await all(runs, "run-1");
    expect(runs.answer("run-1", "x")).toBe(false);
    runs.start("auth login", { instance: "dev" });
    const following = runs.follow("run-2");
    await following?.next();
    expect(runs.answer("run-2", "first")).toBe(true);
    expect(runs.answer("run-2", "second")).toBe(false);
  });

  it("cancels a run, a waiting one included", async () => {
    const started = Promise.withResolvers<void>();
    const runs = runsOf(waitForCancelUseCase(started.resolve), secretUseCase());
    runs.start("wait-for-cancel", { message: "x" });
    await started.promise;
    expect(runs.cancel("run-1")).toBe(true);
    expect((await all(runs, "run-1")).at(-1)).toMatchObject({ type: "error", code: "cancelled" });
    runs.start("auth login", { instance: "dev" });
    const following = runs.follow("run-2");
    await following?.next();
    runs.cancel("run-2");
    expect((await all(runs, "run-2")).at(-1)).toMatchObject({ type: "error", code: "cancelled" });
    expect(runs.cancel("run-9")).toBe(false);
  });

  it("asks a run already cancelled for no secret, so the console can always stop", async () => {
    const started = Promise.withResolvers<void>();
    // Asks for its secret only once it is cancelled.
    const late = secretUseCase(
      (signal) =>
        new Promise((resolve) => {
          signal.addEventListener("abort", () => resolve(), { once: true });
          started.resolve();
        }),
    );
    const runs = runsOf(late);
    runs.start("auth login", { instance: "dev" });
    await started.promise;
    await runs.stop();
    expect(await all(runs, "run-1")).toMatchObject([{ type: "error", code: "cancelled" }]);
  });

  it("ends at once for a page that reconnects after the last event", async () => {
    const runs = runsOf(echoUseCase());
    runs.start("echo-text", { message: "hi" });
    await all(runs, "run-1");
    expect(await all(runs, "run-1", 1)).toEqual([]);
  });

  it("cancels every run when the console stops, and waits for them", async () => {
    const started = Promise.withResolvers<void>();
    let aborted = false;
    const waiting = waitForCancelUseCase(started.resolve, () => {
      aborted = true;
    });
    const runs = runsOf(waiting, echoUseCase());
    runs.start("wait-for-cancel", { message: "x" });
    runs.start("echo-text", { message: "hi" });
    await started.promise;
    await runs.stop();
    expect(aborted).toBe(true);
    expect((await all(runs, "run-1")).at(-1)).toMatchObject({ type: "error", code: "cancelled" });
    expect((await all(runs, "run-2")).at(-1)).toMatchObject({ type: "result" });
  });

  it("forgets the oldest finished runs, never one still running", async () => {
    const started = Promise.withResolvers<void>();
    const runs = runsOf(echoUseCase(), waitForCancelUseCase(started.resolve));
    runs.start("wait-for-cancel", { message: "x" });
    await started.promise;
    for (const message of ["a", "b", "c"]) {
      const id = runs.start("echo-text", { message });
      if (id !== null) await all(runs, id);
    }
    expect(runs.follow("run-2")).toBeNull();
    expect(runs.follow("run-3")).not.toBeNull();
    expect(runs.follow("run-4")).not.toBeNull();
    expect(runs.follow("run-1")).not.toBeNull();
    runs.cancel("run-1");
  });
});

describe("what a run tells the person who looked away (ADR-0090)", () => {
  // Runs whose clock the test moves, and the notices they showed.
  function watched(...useCases: UseCase[]) {
    let now = 0;
    const notices: Notice[] = [];
    const context = { ...FAKE_CONTEXT, clock: () => new Date(now) };
    const runs = createRuns(useCases, context, {
      newId: () => "run-1",
      notify: (notice) => notices.push(notice),
    });
    return { runs, notices, after: (seconds: number) => (now += seconds * 1000) };
  }

  it("says that a long run is done", async () => {
    const gate = Promise.withResolvers<void>();
    const slow = echoUseCase({
      handle: async () => {
        await gate.promise;
        return { echoed: "x" };
      },
    });
    const { runs, notices, after } = watched(slow);
    runs.start("echo-text", { message: "x" });
    after(61);
    gate.resolve();
    await all(runs, "run-1");
    expect(notices).toHaveLength(1);
    expect(notices[0]?.title).toBe("snagentic");
    expect(notices[0]?.text).toEndWith(" is done.");
  });

  it("says that it needs a password, or that it stopped, naming the instance", async () => {
    const gate = Promise.withResolvers<void>();
    const { runs, notices, after } = watched(secretUseCase(() => gate.promise));
    runs.start("auth login", { instance: "dev" });
    after(61);
    gate.resolve();
    await Bun.sleep(0);
    runs.answer("run-1", "pw");
    await all(runs, "run-1");
    expect(notices.map((n) => n.text)).toEqual([
      "“auth login” (dev) needs your password. Open the page to go on.",
      "“auth login” (dev) is done.",
    ]);
    const gone = Promise.withResolvers<void>();
    const failing = watched(
      secretUseCase(async () => {
        await gone.promise;
        throw new Error("unreachable");
      }),
    );
    failing.runs.start("auth login", { instance: "dev" });
    failing.after(61);
    gone.resolve();
    await all(failing.runs, "run-1");
    expect(failing.notices.map((n) => n.text)).toEqual([
      "“auth login” (dev) stopped and needs you. Open the page to see why.",
    ]);
  });

  it("says nothing of a short run, or of one the person stopped", async () => {
    const short = watched(echoUseCase());
    short.runs.start("echo-text", { message: "x" });
    await all(short.runs, "run-1");
    expect(short.notices).toEqual([]);
    const stopped = watched(waitForCancelUseCase());
    stopped.runs.start("wait-for-cancel", { message: "x" });
    stopped.after(61);
    stopped.runs.cancel("run-1");
    await all(stopped.runs, "run-1");
    expect(stopped.notices).toEqual([]);
  });

  it("says what it is doing until it ends", async () => {
    const { runs } = watched(waitForCancelUseCase());
    runs.start("wait-for-cancel", { message: "x" }, FAKE_CONTEXT, "/work");
    expect(runs.working()).toMatchObject([{ id: "run-1", workspace: "/work" }]);
    runs.cancel("run-1");
    await all(runs, "run-1");
    expect(runs.working()).toEqual([]);
  });
});
