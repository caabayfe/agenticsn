import { describe, expect, it } from "bun:test";
import {
  estimateInstall,
  type InstallStepRecord,
  InstallStopError,
  installMeter,
  paceFor,
  planStop,
  stopAdvice,
} from "@snagentic/core";

const report = (...seconds: number[]) =>
  [
    "| Step | Outcome | Detail | Seconds |",
    "|---|---|---|---|",
    ...seconds.map((s, i) => `| module m${i} | done | 5 unit(s) into a \\| b | ${s} |`),
    "| module late | stopped | no answer | 9000 |",
    "| data | done | 10 inserted | 80 |",
  ].join("\n");

describe("the pace of an install (ADR-0079)", () => {
  it("is gentle on a developer instance, which goes offline under a long load", () => {
    expect(paceFor("https://dev12345.service-now.com")).toBe("gentle");
    for (const url of ["https://acmedev.service-now.com", "https://dev1.example.com"]) {
      expect(paceFor(url)).toBe("steady");
    }
  });
});

describe("how long an install takes (ADR-0079)", () => {
  const work = { modules: 10, components: 0, updates: 0, data: false };

  it("reads it from the modules this instance finished before, as a range", () => {
    const { steady } = estimateInstall(work, [report(100, 60), report(110)]);
    expect(steady.low).toBe(10 * 100 + 80);
    expect(steady.high).toBeGreaterThan(2 * steady.low - 100);
  });

  it("has a figure of its own before the instance has finished a few", () => {
    expect(estimateInstall(work, [])).toEqual(estimateInstall(work, [report(1)]));
  });

  // Measured on pdi15, 2026-12-29: 40 applications in 832 s, 92 in 861 s, 199 in 1,285 s, 3 in 60 s.
  it("counts a batch of updates near what it took on a developer instance", () => {
    const seconds = (updates: number) =>
      estimateInstall({ ...work, updates }, []).steady.low - estimateInstall(work, []).steady.low;
    expect([3, 40, 92, 199].map(seconds)).toEqual([60, 780, 936, 1257]);
  });

  it("adds the rests of a gentle pace, longer after a plugin", () => {
    const { steady, gentle } = estimateInstall({ ...work, components: 2 }, []);
    expect(gentle.low - steady.low).toBe(9 * 60 + 2 * 300);
    expect(gentle.high - steady.high).toBe(9 * 60 + 2 * 300);
  });
});

describe("how far an install is (ADR-0079)", () => {
  const end = (n: number, seconds: number, outcome: "done" | "stopped" = "done") => ({
    kind: "end" as const,
    step: `module m${n}`,
    outcome,
    detail: "",
    seconds,
    place: { first: n, last: n, total: 4 },
  });
  const begin = {
    kind: "begin" as const,
    planId: "p",
    title: "t",
    modules: 4,
    finished: 0,
    components: 0,
  };

  it("counts the modules that finished, and what is left at the speed of the last ones", () => {
    const meter = installMeter("steady");
    expect(meter(begin)).toEqual({ done: 0, total: 4, secondsLeft: 480 });
    expect(meter(end(1, 100))).toEqual({ done: 1, total: 4, secondsLeft: 300 });
    expect(meter(end(2, 200))).toEqual({ done: 2, total: 4, secondsLeft: 300 });
    expect(meter(end(3, 50, "stopped"))).toEqual({ done: 2, total: 4, secondsLeft: 300 });
  });

  // On pdi18, 2026-12-22, eleven plugins took an hour and a half without a word of what was left.
  it("counts the plugins still to turn on, and their rests", () => {
    const meter = installMeter("gentle");
    const modules = 4 * (120 + 60);
    expect(meter({ ...begin, components: 2 }).secondsLeft).toBe(modules + 2 * 480);
    const plugin = { ...end(1, 30), step: "activate com.snc.x", place: null };
    expect(meter(plugin).secondsLeft).toBe(modules + 480);
    expect(meter({ ...plugin, step: "check fields" }).secondsLeft).toBe(modules + 480);
  });

  it("counts the rests of a gentle pace, and starts from what an earlier run finished", () => {
    const meter = installMeter("gentle");
    expect(meter({ ...begin, finished: 2 })).toMatchObject({ done: 2 });
    expect(meter(end(3, 100))).toEqual({ done: 3, total: 4, secondsLeft: 160 });
  });
});

describe("what a stop means for the person (ADR-0079)", () => {
  const stopped = (detail: string, code?: string): InstallStepRecord => ({
    step: "module incident",
    outcome: "stopped",
    detail,
    seconds: 1,
    ...(code === undefined ? {} : { code }),
  });

  it("knows what an instance that does not answer needs", () => {
    expect(stopAdvice(stopped("x", "instance-unreachable")).kind).toBe("no-answer");
    expect(stopAdvice(stopped("x", "request-timed-out")).kind).toBe("no-answer");
    expect(stopAdvice(stopped("x", "instance-hibernating"))).toMatchObject({ kind: "asleep" });
    expect(stopAdvice(stopped("x", "authentication-failed"))).toMatchObject({
      kind: "sign-in",
      action: "sign-in",
    });
  });

  it("reads the code alone, whatever the words", () => {
    for (const kind of ["changed-there", "disk-full", "rows", "merge-conflict"]) {
      expect(`${stopAdvice(stopped("reworded", kind)).kind}`).toBe(kind);
    }
    expect(stopAdvice(stopped("merge conflicts: a", "git-command-failed")).kind).toBe("other");
    expect(stopAdvice(stopped("x", "pending-delivery-target")).kind).toBe("half-delivered");
    expect(stopAdvice(stopped("x", "record-changed-on-instance")).kind).toBe("changed-there");
  });

  it("gives a stop's own error what to do next", () => {
    const error = new InstallStopError("disk-full", "no space");
    expect(error).toMatchObject({ code: "disk-full", message: "no space" });
    expect(error.hint).toBe(stopAdvice(stopped("x", "disk-full")).next);
  });

  it("names what a person must deal with first when a plan is not ready", () => {
    const none = { problems: [], gate: { blocking: [] }, held: false };
    const drift = { kind: "drift" as const };
    const unfinished = { kind: "unsafe" as const, cause: "unfinished-delivery" as const };
    const uncommitted = { kind: "build" as const, cause: "uncommitted-source" as const };
    expect(planStop(none)).toBe("other");
    expect(planStop({ ...none, problems: [{ kind: "unsafe" }] })).toBe("other");
    expect(planStop({ ...none, problems: [uncommitted] })).toBe("local-changes");
    expect(planStop({ ...none, problems: [uncommitted], held: true })).toBe("other-update-set");
    expect(planStop({ ...none, problems: [drift], held: true })).toBe("changed-there");
    expect(planStop({ ...none, problems: [drift, unfinished] })).toBe("half-delivered");
    const gate = { blocking: [{ ruleId: "SN-MNT-012" }] };
    expect(planStop({ ...none, problems: [unfinished], gate })).toBe("component-missing");
  });

  it("names only an action the page can take, and invents nothing for what it does not know", () => {
    expect(stopAdvice(stopped("x", "not-merged")).action).toBe("read-again");
    expect(stopAdvice(stopped("x", "other-update-set")).action).toBeNull();
    expect(stopAdvice(stopped("HTTP 500: null"))).toMatchObject({ kind: "other", action: null });
  });
});
