import { TableName } from "../../kernel/table-name";
import type { KeysetPager } from "../../sync/index";

// The records of the instance that a client's rows name, read for the install plan (ADR-0087):
// exact names on the key field, many in one query, through the shared pager (ADR-0016).

// The characters of names one query may hold, encoded: the request's address stays far below
// what the instance accepts.
const NAMES_PER_QUERY = 3000;

export interface ExistingRead {
  readonly found: readonly { readonly value: string; readonly sysId: string }[];
  // Names not asked for: in an encoded query they would mean something else.
  readonly unread: readonly string[];
}

const changesQuery = (name: string) => name.includes("^") || /^javascript:/i.test(name);

// The names in groups that each fit one query.
function groups(names: readonly string[], field: string): string[][] {
  const result: string[][] = [];
  let room = 0;
  for (const name of names) {
    // A name with a comma is asked for apart, with its own condition.
    const size = encodeURIComponent(name).length + (name.includes(",") ? field.length + 9 : 3);
    const last = result.at(-1);
    if (last === undefined || size > room) {
      result.push([name]);
      room = NAMES_PER_QUERY - size;
    } else {
      last.push(name);
      room -= size;
    }
  }
  return result;
}

function named(field: string, names: readonly string[]): string {
  const plain = names.filter((n) => !n.includes(","));
  return [
    ...(plain.length === 0 ? [] : [`${field}IN${plain.join(",")}`]),
    ...names.filter((n) => n.includes(",")).map((n) => `${field}=${n}`),
  ].join("^OR");
}

interface RecordsAsked {
  readonly table: string;
  // What holds for every record, beside the names.
  readonly same: readonly { readonly field: string; readonly value: string }[];
  readonly field: string;
  readonly values: readonly string[];
  readonly fields: readonly string[];
}

// The records whose field has one of the values, with the fields asked for and their sys_id.
export async function findRecords(
  pager: KeysetPager,
  { table, same, field, values, fields }: RecordsAsked,
  signal: AbortSignal,
): Promise<readonly Readonly<Record<string, string>>[]> {
  const asked = [...new Set(values)].filter((value) => !changesQuery(value));
  const always = same.filter(({ value }) => !changesQuery(value));
  const found: Readonly<Record<string, string>>[] = [];
  for (const group of groups(asked, field)) {
    // Conditions joined by OR come last: what is the same for all holds for each of them.
    const base = [...always.map((s) => `${s.field}=${s.value}`), named(field, group)].join("^");
    const listing = {
      kind: "snapshot" as const,
      table: TableName.parse(table),
      base,
      fields: [...new Set(["sys_id", field, ...fields])],
    };
    for await (const row of pager.rows(listing, signal)) found.push(row);
  }
  return found;
}

export async function findExisting(
  pager: KeysetPager,
  table: string,
  field: string,
  values: readonly string[],
  signal: AbortSignal,
): Promise<ExistingRead> {
  const records = await findRecords(pager, { table, same: [], field, values, fields: [] }, signal);
  return {
    found: records.map((row) => ({ value: row[field] ?? "", sysId: row["sys_id"] ?? "" })),
    unread: [...new Set(values)].filter(changesQuery),
  };
}
