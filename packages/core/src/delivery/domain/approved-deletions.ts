// A deletion an approved plan lists (ADR-0033, ADR-0038 item 2.1): by sys_id, or, for a record
// the platform names by its keys (a related list's layout), by the plain values of those keys.
// `version`: what the instance held when the plan was made (ADR-0095): changed since, the record
// is not deleted.
export type ApprovedDeletion = { readonly table: string; readonly version?: string } & (
  | { readonly sysId: string }
  | { readonly keys: Readonly<Record<string, string>> }
);
