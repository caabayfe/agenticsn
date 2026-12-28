// The lines an install's text adds for a person who leaves it running (ADR-0079): about how long
// it takes, and what a stop means.

interface Range {
  readonly low: number;
  readonly high: number;
}

export interface UnattendedView {
  readonly pace: "gentle" | "steady";
  readonly time: { readonly gentle: Range; readonly steady: Range };
  readonly stop: { readonly says: string; readonly next: string } | null;
}

function duration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 30) / 2} h`;
}

export const timeLine = ({ pace, time }: UnattendedView): string =>
  `  time: about ${duration(time[pace].low)} to ${duration(time[pace].high)}, ${
    pace === "gentle" ? "resting between modules (--pace steady goes straight on)" : "with no rests"
  }`;

export const stopLines = ({ stop }: UnattendedView): string[] =>
  stop === null ? [] : [stop.says, stop.next];
