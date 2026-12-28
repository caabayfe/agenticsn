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

export async function findExisting(
  pager: KeysetPager,
  table: string,
  field: string,
  values: readonly string[],
  signal: AbortSignal,
): Promise<ExistingRead> {
  const names = [...new Set(values)];
  const unread = names.filter(changesQuery);
  const asked = names.filter((n) => !changesQuery(n));
  const found: { value: string; sysId: string }[] = [];
  for (const group of groups(asked, field)) {
    const listing = {
      kind: "snapshot" as const,
      table: TableName.parse(table),
      base: named(field, group),
      fields: ["sys_id", field],
    };
    for await (const row of pager.rows(listing, signal)) {
      found.push({ value: row[field] ?? "", sysId: row["sys_id"] ?? "" });
    }
  }
  return { found, unread };
}
