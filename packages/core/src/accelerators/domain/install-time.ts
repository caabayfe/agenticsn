import { type Pace, REST_SECONDS } from "./install-pace";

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
  // Plugins and store applications it activates, installs or upgrades.
  readonly components: number;
  readonly data: boolean;
}

// Measured on developer instances, 2026-11 and 2026-12: used until the instance has finished
// enough modules of its own.
const USUAL = { module: 120, component: 180, data: 100, pull: 80 } as const;
const ENOUGH = 3;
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
  const rest = work.components * USUAL.component + (work.data ? USUAL.data : 0) + USUAL.pull;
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
  // Null until a module has finished in this run.
  readonly secondsLeft: number | null;
}

type Seen =
  | { readonly kind: "begin"; readonly modules: number; readonly finished: number }
  | {
      readonly kind: "end";
      readonly outcome: "done" | "skipped" | "stopped";
      readonly seconds: number;
      readonly place: {
        readonly first: number;
        readonly last: number;
        readonly total: number;
      } | null;
    }
  | { readonly kind: "start" | "rest" | "waiting" };

const LAST = 5;

// Follows a run's events and says how far it is after each.
export function installMeter(pace: Pace): (event: Seen) => HowFar {
  const speeds: number[] = [];
  let far: HowFar = { done: 0, total: 0, secondsLeft: null };
  const left = (count: number) => {
    const last = speeds.slice(-LAST);
    if (last.length === 0) return null;
    const mean = last.reduce((n, s) => n + s, 0) / last.length;
    return Math.round(count * (mean + (pace === "gentle" ? REST_SECONDS.module : 0)));
  };
  return (event) => {
    if (event.kind === "begin") {
      far = {
        done: event.finished,
        total: event.modules,
        secondsLeft: left(event.modules - event.finished),
      };
    }
    if (event.kind === "end" && event.place !== null && event.outcome !== "stopped") {
      const { first, last, total } = event.place;
      // Those already installed go together, and say nothing of how long a new one takes.
      if (first === last) speeds.push(event.seconds);
      far = { done: last, total, secondsLeft: left(total - last) };
    }
    return far;
  };
}
