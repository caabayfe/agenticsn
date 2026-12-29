import { type Pace, REST_SECONDS } from "./install-pace";
import type { InstallPlan } from "./install-plan";

// How long an install takes (ADR-0079): before it, from what this instance's own reports show;
// while it runs, from its last modules. Estimates, so the first is a range. Pure.

export interface Range {
  readonly low: number;
  readonly high: number;
}

export interface InstallTime {
  readonly gentle: Range;
  readonly steady: Range;
}

export interface Work {
  readonly modules: number;
  // Plugins and store applications it activates or installs.
  readonly components: number;
  // Store applications it brings to their latest version, in one batch (ADR-0088).
  readonly updates: number;
  readonly data: boolean;
}

// Measured on developer instances, 2026-11 and 2026-12: used until the instance has finished
// enough modules of its own.
const USUAL = { module: 120, component: 180, data: 100, pull: 80 } as const;
const ENOUGH = 3;
// A batch of application updates: about 20 s each, until what the batch shares takes over
// (measured on pdi15, 2026-12-29, with batches of 3 to 199).
const updateSeconds = (count: number): number => Math.min(count * 20, 660 + count * 3);
// Modules take longer as the workspace grows and as they hold more: up to about this much.
const SLOWER = 2.5;

// The seconds of each module step a report shows done.
function moduleSeconds(report: string): number[] {
  return report.split("\n").flatMap((line) => {
    if (!/^\| module \S+ \| done \|/.test(line)) return [];
    const seconds = Number(/\| ([\d.]+) \|$/.exec(line.trim())?.[1]);
    return Number.isFinite(seconds) ? [seconds] : [];
  });
}

function median(all: readonly number[]): number {
  const sorted = [...all].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
}

export function estimateInstall(work: Work, reports: readonly string[]): InstallTime {
  const seen = reports.flatMap(moduleSeconds);
  const module = seen.length < ENOUGH ? USUAL.module : median(seen);
  const components = work.components * USUAL.component + updateSeconds(work.updates);
  const rest = components + (work.data ? USUAL.data : 0) + USUAL.pull;
  const steady = {
    low: Math.round(work.modules * module + rest),
    high: Math.round((work.modules * module + rest) * SLOWER),
  };
  const rests =
    Math.max(0, work.modules - 1) * REST_SECONDS.module + work.components * REST_SECONDS.component;
  return { steady, gentle: { low: steady.low + rests, high: steady.high + rests } };
}

export interface HowFar {
  // Modules finished, of those the install delivers.
  readonly done: number;
  readonly total: number;
  readonly secondsLeft: number;
}

type Seen =
  | {
      readonly kind: "begin";
      readonly modules: number;
      readonly finished: number;
      readonly components: number;
    }
  | {
      readonly kind: "end";
      readonly step: string;
      readonly outcome: "done" | "skipped" | "stopped";
      readonly seconds: number;
      readonly place: {
        readonly first: number;
        readonly last: number;
        readonly total: number;
      } | null;
    }
  | { readonly kind: "start" | "rest" | "waiting" };

const COMPONENT_STEP = /^(activate|install) /;

// The plugins and store applications a plan still changes, given the steps already finished.
export function componentsLeft(plan: InstallPlan, finished: ReadonlySet<string>): number {
  const planned = plan.components.filter((c) => ["activate", "install"].includes(c.action)).length;
  const done = [...finished].filter((name) => COMPONENT_STEP.test(name)).length;
  return Math.max(0, planned - done);
}

const LAST = 5;

// Follows a run's events and says how far it is after each: at the usual speed until this run has
// finished a module of its own.
export function installMeter(pace: Pace): (event: Seen) => HowFar {
  const speeds: number[] = [];
  const rest = pace === "gentle" ? REST_SECONDS : { module: 0, component: 0 };
  let components = 0;
  let done = 0;
  let total = 0;
  const speed = () => {
    const last = speeds.slice(-LAST);
    return last.length === 0 ? USUAL.module : last.reduce((n, s) => n + s, 0) / last.length;
  };
  return (event) => {
    if (event.kind === "begin") {
      ({ components, modules: total, finished: done } = event);
    }
    if (event.kind === "end" && event.outcome !== "stopped") {
      if (event.place !== null) {
        ({ last: done, total } = event.place);
        // Those already installed go together, and say nothing of how long a new one takes.
        if (event.place.first === done) speeds.push(event.seconds);
      } else if (COMPONENT_STEP.test(event.step)) {
        components = Math.max(0, components - 1);
      }
    }
    const secondsLeft = Math.round(
      components * (USUAL.component + rest.component) + (total - done) * (speed() + rest.module),
    );
    return { done, total, secondsLeft };
  };
}
