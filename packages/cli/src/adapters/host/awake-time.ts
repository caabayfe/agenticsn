import type { AwakeTime } from "../../registry/use-case";

// The time this computer was awake during a run (ADR-0079). No system clock says it the same way
// on every platform, so a timer beats while the computer is awake: a gap much longer than a beat
// is time it slept, and is left out.

const BEAT = 15_000;
const ASLEEP = 4 * BEAT;

const everyBeat = (beat: () => void): (() => void) => {
  const timer = setInterval(beat, BEAT);
  // The timer alone keeps nothing running.
  timer.unref();
  return () => clearInterval(timer);
};

export function awakeTimeWith(
  now: () => number,
  beats: (beat: () => void) => () => void,
): ReturnType<AwakeTime> {
  let last = now();
  let awake = 0;
  const elapsed = () => {
    const at = now();
    const gap = at - last;
    last = at;
    if (gap > 0 && gap < ASLEEP) awake += gap;
    return awake;
  };
  return { elapsed, stop: beats(elapsed) };
}

export const awakeTime: AwakeTime = () => awakeTimeWith(Date.now, everyBeat);
