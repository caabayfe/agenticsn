// ServiceNow's raw timestamps: "YYYY-MM-DD HH:MM:SS", in UTC.
export function parseRawTimestamp(timestamp: string): number {
  const time = Date.parse(`${timestamp.replace(" ", "T")}Z`);
  if (Number.isNaN(time)) {
    throw new Error(`not a raw UTC timestamp: ${timestamp}`);
  }
  return time;
}

export function formatRawTimestamp(time: number): string {
  return new Date(time).toISOString().slice(0, 19).replace("T", " ");
}

// Raw UTC timestamp in ServiceNow's format.
export function rawTimestamp(date: Date): string {
  return formatRawTimestamp(date.getTime());
}

// Whole minutes between a raw UTC timestamp ("YYYY-MM-DD HH:MM:SS") and now.
export function minutesSince(timestamp: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - parseRawTimestamp(timestamp)) / 60_000));
}
