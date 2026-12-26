// A record the workspace delivered that was saved on the instance since: by a person, or by an
// install from another workspace. A push compares only what moved in source, so it never meets
// one whose source stayed as it was.
export interface SavedRecord {
  readonly table: string;
  readonly name: string;
}

const NAMED = 3;

// The report's words for them: by table, the first few named.
export function savedSinceLine(records: readonly SavedRecord[]): string {
  if (records.length === 0) return "";
  const tables = [...Map.groupBy(records, (r) => r.table)].map(([table, found]) => {
    const names = found.slice(0, NAMED).map((r) => r.name);
    const more = found.length > NAMED ? ` and ${found.length - NAMED} more` : "";
    return `${table}: ${names.join(", ")}${more}`;
  });
  return `${records.length} record(s) were saved on the instance since this workspace delivered them, and are kept as they are (${tables.join("; ")}): someone, or an install from another workspace, may have changed them`;
}
