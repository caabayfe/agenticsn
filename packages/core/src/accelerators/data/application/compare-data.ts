import {
  type CompareContext,
  type DataRow,
  keyPaths,
  type ModuleEntity,
  type NamedRecord,
  namedRecords,
  nameFields,
  type RowState,
  rowState,
  rowsQuery,
  USERS,
} from "../domain/compare-rows";
import type { InstanceRecords } from "../ports";

interface CompareQuery {
  readonly pack: string;
  // Those a load takes on this instance, in its order.
  readonly entities: readonly ModuleEntity[];
  readonly rows: ReadonlyMap<string, readonly DataRow[]>;
  // Names to look up beside those of the rows, by entity.
  readonly names: ReadonlyMap<string, readonly string[]>;
  readonly distinct: readonly string[];
  readonly joins: readonly string[];
  readonly signal: AbortSignal;
}

interface Comparison {
  // One for each row, by entity.
  readonly states: ReadonlyMap<string, readonly RowState[]>;
  // The names ServiceNow has, by entity.
  readonly named: CompareContext["named"];
}

// The names each entity of one key column is looked up by: its own rows', and every row's that
// names one of its records.
function wantedNames({ entities, rows, names }: CompareQuery): Map<string, Set<string>> {
  const wanted = new Map<string, Set<string>>();
  const want = (entity: string, all: readonly (string | undefined)[]) => {
    const known = wanted.get(entity) ?? new Set();
    for (const name of all) if (name !== undefined && name.trim() !== "") known.add(name.trim());
    wanted.set(entity, known);
  };
  for (const entity of entities) {
    const mine = rows.get(entity.entity) ?? [];
    const [key = ""] = entity.key;
    if (entity.key.length === 1)
      want(
        entity.entity,
        mine.map((row) => row[key]),
      );
    for (const { name, references } of entity.columns) {
      if (references !== null)
        want(
          references,
          mine.map((row) => row[name]),
        );
    }
  }
  for (const [entity, all] of names) want(entity, all);
  return wanted;
}

async function userNames(
  records: InstanceRecords,
  { entities, rows, signal }: CompareQuery,
): Promise<Map<string, string>> {
  const people = entities
    .filter((e) => e.target === USERS)
    .flatMap((e) => rows.get(e.entity) ?? []);
  const values = people.map((row) => (row["email"] ?? "").trim()).filter((email) => email !== "");
  if (values.length === 0) return new Map();
  const fields = ["user_name", "email"];
  const found = await records.find(
    { table: USERS, same: [], field: "email", values, fields },
    signal,
  );
  return new Map(
    found.map((r) => [(r["email"] ?? "").toLowerCase(), r["user_name"] ?? ""] as const),
  );
}

// The records the names of one key column find, by entity.
async function readNamed(
  records: InstanceRecords,
  query: CompareQuery,
): Promise<Map<string, ReadonlyMap<string, NamedRecord>>> {
  const { pack, entities, signal } = query;
  const named = new Map<string, ReadonlyMap<string, NamedRecord>>();
  const wanted = wantedNames(query);
  for (const entity of entities) {
    const [path] = keyPaths(entity, entities) ?? [];
    const values = [...(wanted.get(entity.entity) ?? [])];
    if (path === undefined || entity.target === null || values.length === 0) continue;
    if (entity.key.length !== 1) continue;
    const fields = [path, ...nameFields(entity)];
    const asked = { table: entity.target, same: [], field: path, values, fields };
    const found = await records.find(asked, signal);
    named.set(entity.entity, namedRecords(pack, entity, path, found));
  }
  return named;
}

// The records the keys of several columns may find, by entity.
async function readKeyed(records: InstanceRecords, { entities, rows, signal }: CompareQuery) {
  const keyed = new Map<string, readonly DataRow[]>();
  for (const entity of entities) {
    const paths = entity.key.length === 1 ? null : keyPaths(entity, entities);
    const asked = paths === null ? null : rowsQuery(entity, paths, rows.get(entity.entity) ?? []);
    if (asked !== null) keyed.set(entity.entity, await records.find(asked, signal));
  }
  return keyed;
}

// What a load would do with a client's rows, read from the instance and nothing written: one read
// for each batch of names, never a listing of a whole table (ADR-0016).
export async function compareData(
  records: InstanceRecords,
  query: CompareQuery,
): Promise<Comparison> {
  const { entities, rows, distinct, joins } = query;
  const context: CompareContext = {
    entities,
    named: await readNamed(records, query),
    keyed: await readKeyed(records, query),
    emails: await userNames(records, query),
    distinct,
    joins,
  };
  const states = entities.map((entity) => {
    const mine = rows.get(entity.entity) ?? [];
    return [entity.entity, mine.map((row) => rowState(entity, row, context))] as const;
  });
  return { states: new Map(states), named: context.named };
}
