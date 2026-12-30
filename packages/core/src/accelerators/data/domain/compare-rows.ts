// What a load would do with each row of a client's own data, from what the instance has (ADR-0092,
// decision 6): the same rule as the pack's loaders, which have the last word. Pure.
import type { DataEntity } from "../../pack/domain/manifest-types";
import { anchorOf } from "./anchors";

export type DataRow = Readonly<Record<string, string>>;
export type ModuleEntity = DataEntity & { readonly module: string };

// Somebody ServiceNow has already, who would join a team of a load and get its access.
export interface Join {
  // The row's key, which a person's yes names: this person in this team, and no other.
  readonly id: string;
  readonly person: string;
}

export type RowState =
  // joins: a person said yes to it.
  | { readonly kind: "new"; readonly joins?: Join }
  // Not until a person says yes.
  | { readonly kind: "asks"; readonly joins: Join }
  | { readonly kind: "there" }
  // It would change what the client has: an administrator decides it.
  | { readonly kind: "left"; readonly why: string }
  // Somebody with the same email has another user ID: the same person, or not.
  | { readonly kind: "double"; readonly other: string }
  // What it writes cannot be looked up: the load says.
  | { readonly kind: "unread" };

// Records asked for by the values of one field, which may be a field of a record it names
// (group.name). `same` holds for all of them.
export interface RecordsQuery {
  readonly table: string;
  readonly same: readonly { readonly field: string; readonly value: string }[];
  readonly field: string;
  readonly values: readonly string[];
  readonly fields: readonly string[];
}

export const USERS = "sys_user";
export const GROUPS = "sys_user_group";
// What gives a team's rights to somebody, or a right to a team.
export const MEMBERS = "sys_user_grmember";
const GRANTS = [MEMBERS, "sys_group_has_role"];

const lower = (text: string | undefined): string => (text ?? "").trim().toLowerCase();

// What a row is known by: the values of its key.
export const rowKey = (entity: DataEntity, row: DataRow): string =>
  entity.key.map((name) => (row[name] ?? "").trim()).join(" / ");

// Whether a person's yes names this row.
export const saidYes = (joins: readonly string[], key: string): boolean =>
  joins.some((id) => lower(id) === lower(key));

const fieldOf = (entity: DataEntity, column: string): string | null =>
  entity.columns.find((c) => c.name === column)?.field ?? null;

// Where a column's value is found on a record of the target table: null where the pack does not
// say so, or finds the record another way.
function pathOf(entity: DataEntity, name: string, entities: readonly DataEntity[]): string | null {
  const column = entity.columns.find((c) => c.name === name);
  if (column === undefined || column.field === null) return null;
  if (column.by !== null) return `${column.field}.${column.by}`;
  if (column.references === null) return column.field;
  const other = entities.find((e) => e.entity === column.references);
  const key = other === undefined ? null : fieldOf(other, other.key[0] ?? "");
  return key === null ? null : `${column.field}.${key}`;
}

// The key of an entity as fields of its target table; null when its records cannot be looked up.
export function keyPaths(
  entity: DataEntity,
  entities: readonly DataEntity[],
): readonly string[] | null {
  if (entity.target === null) return null;
  const paths = entity.key.flatMap((name) => pathOf(entity, name, entities) ?? []);
  return new Set(paths).size === entity.key.length ? paths : null;
}

// The one read that finds the records of these rows: by the key's most telling field, with what
// is the same in every row beside it.
export function rowsQuery(
  entity: DataEntity,
  paths: readonly string[],
  rows: readonly DataRow[],
): RecordsQuery | null {
  const values = entity.key.map((name) => [
    ...new Set(rows.map((row) => (row[name] ?? "").trim()).filter((value) => value !== "")),
  ]);
  const most = Math.max(...values.map((v) => v.length));
  const at = values.findLastIndex((v) => v.length === most);
  if (entity.target === null || most === 0) return null;
  const always = (i: number) => rows.every((row) => (row[entity.key[i] ?? ""] ?? "").trim() !== "");
  return {
    table: entity.target,
    same: paths.flatMap((field, i) => {
      const [value = "", ...others] = values[i] ?? [];
      return i !== at && value !== "" && others.length === 0 && always(i) ? [{ field, value }] : [];
    }),
    field: paths[at] ?? "",
    values: values[at] ?? [],
    fields: paths,
  };
}

// A record a name of the client's rows finds.
export interface NamedRecord {
  // The name as ServiceNow has it.
  readonly name: string;
  // An earlier load of the pack created it.
  readonly loaded: boolean;
  // A person who has signed in: the account is in use.
  readonly inUse: boolean;
  // A person's full name, where ServiceNow has one.
  readonly person: string;
}

// By entity, then by name in lower case.
type NamedRecords = ReadonlyMap<string, ReadonlyMap<string, NamedRecord>>;

// The fields read of the records an entity's names find.
export const nameFields = ({ target }: DataEntity): readonly string[] =>
  target === USERS ? ["last_login", "name"] : [];

export function namedRecords(
  pack: string,
  entity: ModuleEntity,
  path: string,
  records: readonly DataRow[],
): ReadonlyMap<string, NamedRecord> {
  const named = records.map((record) => {
    const name = record[path] ?? "";
    const loaded = record["sys_id"] === anchorOf(pack, entity.module, entity.entity, name);
    const inUse = (record["last_login"] ?? "") !== "";
    return [lower(name), { name, loaded, inUse, person: record["name"] || name }] as const;
  });
  return new Map(named);
}

// The record of a table that a row names, where ServiceNow has it.
function namedIn(
  table: string,
  entity: DataEntity,
  row: DataRow,
  { entities, named }: CompareContext,
): NamedRecord | undefined {
  const column = entity.columns.find(
    (c) => entities.find((e) => e.entity === c.references)?.target === table,
  );
  return named.get(column?.references ?? "")?.get(lower(row[column?.name ?? ""]));
}

// Why an administrator has to add the row, or null.
function refusal(entity: DataEntity, row: DataRow, context: CompareContext): string | null {
  const { target } = entity;
  if (target === null || !GRANTS.includes(target)) return null;
  const team = namedIn(GROUPS, entity, row, context);
  if (team === undefined || team.loaded) return null;
  return target === MEMBERS
    ? `${team.name} is a team the client already has: joining it gives its access`
    : `${team.name} is a team the client already has: it keeps the access it has`;
}

// Nobody is asked about the people a load created, until they use ServiceNow.
function joinOf(entity: DataEntity, row: DataRow, context: CompareContext): Join | null {
  if (entity.target !== MEMBERS) return null;
  const found = namedIn(USERS, entity, row, context);
  if (found === undefined || (found.loaded && !found.inUse)) return null;
  return { id: rowKey(entity, row), person: found.person };
}

export interface CompareContext {
  readonly entities: readonly DataEntity[];
  readonly named: NamedRecords;
  // The records the key of several columns finds, by entity.
  readonly keyed: ReadonlyMap<string, readonly DataRow[]>;
  // User names by email, both in lower case, as ServiceNow has them.
  readonly emails: ReadonlyMap<string, string>;
  // The user IDs a person said are somebody else than who has their email.
  readonly distinct: readonly string[];
  // The keys of the rows a person said yes to, of people who join a team.
  readonly joins: readonly string[];
}

function doubleOf(entity: DataEntity, row: DataRow, context: CompareContext): string | null {
  if (entity.target !== USERS) return null;
  const id = lower(row[entity.key[0] ?? ""]);
  if (context.distinct.some((other) => lower(other) === id)) return null;
  const other = context.emails.get(lower(row["email"]));
  return other === undefined || lower(other) === id ? null : other;
}

export function rowState(entity: DataEntity, row: DataRow, context: CompareContext): RowState {
  const paths = keyPaths(entity, context.entities);
  if (paths === null) return { kind: "unread" };
  const [only = ""] = entity.key;
  const there =
    entity.key.length === 1
      ? context.named.get(entity.entity)?.has(lower(row[only])) === true
      : (context.keyed.get(entity.entity) ?? []).some((record) =>
          entity.key.every((name, i) => lower(record[paths[i] ?? ""]) === lower(row[name])),
        );
  if (there) return { kind: "there" };
  const why = refusal(entity, row, context);
  if (why !== null) return { kind: "left", why };
  const joins = joinOf(entity, row, context);
  if (joins !== null) return { kind: saidYes(context.joins, joins.id) ? "new" : "asks", joins };
  const other = doubleOf(entity, row, context);
  return other === null ? { kind: "new" } : { kind: "double", other };
}
