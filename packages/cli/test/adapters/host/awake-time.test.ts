import { describe, expect, it } from "bun:test";
import { awakeTime, awakeTimeWith } from "../../../src/adapters/host/awake-time";

const MINUTE = 60_000;

// A clock and a timer the test moves: `pass` lets time go by with the computer awake, `sleep`
// with it asleep, when no timer fires.
function computer() {
  let now = 1_000;
  let beat = () => {};
  let stopped = false;
  const time = awakeTimeWith(
    () => now,
    (tick) => {
      beat = tick;
      return () => {
        stopped = true;
      };
    },
  );
  return {
    time,
    stopped: () => stopped,
    sleep: (ms: number) => {
      now += ms;
    },
    pass: (ms: number) => {
      for (let left = ms; left > 0; left -= 15_000) {
        now += Math.min(left, 15_000);
        beat();
      }
    },
  };
}

describe("the time this computer was awake (ADR-0079)", () => {
  // Found on pdi18, 2026-12-24: the computer slept 13 hours in the data step, and the page said
  // the install took 18 h of work.
  it("leaves out the hours it slept", () => {
    const { time, pass, sleep } = computer();
    pass(5 * MINUTE);
    sleep(13 * 60 * MINUTE);
    // The step that was cut off ends before the timer fires again.
    expect(time.elapsed()).toBe(5 * MINUTE);
    pass(2 * MINUTE);
    expect(time.elapsed()).toBe(7 * MINUTE);
  });

  it("counts what happens between two beats, and never goes back with the clock", () => {
    const { time, sleep } = computer();
    sleep(4_000);
    expect(time.elapsed()).toBe(4_000);
    sleep(-60 * MINUTE);
    expect(time.elapsed()).toBe(4_000);
  });

  it("ends its timer", () => {
    const { time, stopped } = computer();
    time.stop();
    expect(stopped()).toBe(true);
    const real = awakeTime();
    expect(real.elapsed()).toBeGreaterThanOrEqual(0);
    real.stop();
  });
});
