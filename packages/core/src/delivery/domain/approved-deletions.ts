// A deletion an approved plan lists (ADR-0033, ADR-0038 item 2.1): by sys_id, or, for a record
// the platform names by its keys (a related list's layout), by the plain values of those keys.
export type ApprovedDeletion =
  | { readonly table: string; readonly sysId: string }
  | { readonly table: string; readonly keys: Readonly<Record<string, string>> };
