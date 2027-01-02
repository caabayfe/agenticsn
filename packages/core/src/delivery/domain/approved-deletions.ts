// What an approved install plan lets its steps do with the records its version no longer has: no
// other is deleted, given back or forgotten (ADR-0095).
export interface ApprovedRemovals {
  readonly deletions: readonly ApprovedDeletion[];
  // The update names of those it stops holding and leaves on the instance: ServiceNow's, which get
  // ServiceNow's version back, and data.
  readonly released: readonly string[];
}

// A deletion an approved plan lists (ADR-0033, ADR-0038 item 2.1): by sys_id, or, for a record
// the platform names by its keys (a related list's layout), by the plain values of those keys.
// `version`: what the instance held when the plan was made (ADR-0095): changed since, the record
// is not deleted.
export type ApprovedDeletion = { readonly table: string; readonly version?: string } & (
  | { readonly sysId: string }
  | { readonly keys: Readonly<Record<string, string>> }
);
