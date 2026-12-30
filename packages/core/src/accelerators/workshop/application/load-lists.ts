// Adds a client's lists to their development instance (ADR-0092, decision 6): only the rows that
// are new, through the pack's own loaders, which leave a record that is there as it is.
import { type LoadResult, loadData } from "../../data/application/load-data";
import type { DataRow, ModuleEntity } from "../../data/domain/compare-rows";
import type { DataDomain } from "../../data/domain/data-domain";
import { LoadConfirmationRequiredError } from "../../data/domain/errors";
import type { Template } from "../../data/domain/templates";
import type { ImportSetWriter } from "../../data/ports";
import { columnNames } from "../domain/check-workshop";
import { givenBy, isSent, isWaiting, type LoadRow, sentRows } from "../domain/list-load";
import {
  type CompareDependencies,
  type ComparedLists,
  compareLists,
  type ListsQuery,
} from "./compare-lists";

export interface LoadListsDependencies extends CompareDependencies {
  readonly importer: ImportSetWriter;
}

interface LoadListsQuery extends ListsQuery {
  readonly domain: DataDomain;
  readonly confirm: boolean;
  // Names the folder that keeps what was added: YYYY-MM-DD-HHMMSS.
  readonly at: string;
  // Told what is being added, and how many rows it has.
  readonly loading?: (what: string, rows: number) => void;
}

interface AddedRecord {
  readonly table: string;
  readonly key: string;
  readonly sysId: string;
}

export interface LoadedLists {
  readonly before: ComparedLists;
  readonly lists: readonly {
    readonly name: string;
    // Rows that added a record.
    readonly added: readonly string[];
    readonly left: readonly { readonly name: string; readonly why: string }[];
    readonly failed: readonly {
      readonly name: string;
      readonly why: string;
      readonly action: string;
    }[];
    // Rows that need the person's answer or correction first.
    readonly waiting: number;
  }[];
  readonly added: readonly AddedRecord[];
  // Where the list of what was added is kept; null when nothing was.
  readonly folder: string | null;
  readonly complete: boolean;
}

// Each entity's rows as a template, without a file: what comes from a client stays in memory.
function templatesOf(
  entities: readonly ModuleEntity[],
  rows: ReadonlyMap<string, readonly DataRow[]>,
): ReadonlyMap<string, Template> {
  return new Map(
    entities.map((entity) => {
      const columns = columnNames(entity);
      const cells = (rows.get(entity.entity) ?? []).map((row) => columns.map((c) => row[c] ?? ""));
      return [entity.file, { columns, rows: cells }] as const;
    }),
  );
}

// What the rows name and no row sent gives: the comparison found each of them there.
function knownTo(
  entities: readonly ModuleEntity[],
  rows: ReadonlyMap<string, readonly DataRow[]>,
): ReadonlyMap<string, readonly string[]> {
  const known = new Map<string, string[]>();
  for (const entity of entities) {
    for (const { name, references } of entity.columns) {
      if (references === null) continue;
      const names = (rows.get(entity.entity) ?? []).map((row) => row[name] ?? "");
      known.set(references, [...(known.get(references) ?? []), ...names]);
    }
  }
  return known;
}

interface Said {
  readonly row: LoadRow;
  readonly why: string;
  readonly action: string;
}

const once = <T extends { readonly name: string }>(all: readonly T[]): readonly T[] => [
  ...new Map(all.map((one) => [one.name, one] as const)).values(),
];

// What the load came to, by list and row, from the keys its report names.
function byList(before: ComparedLists, { entities }: LoadResult): LoadedLists["lists"] {
  const rows = before.lists.flatMap((l) => l.rows);
  const at = (name: string, key: string): readonly LoadRow[] => {
    const entity = before.entities.find((e) => e.entity === name);
    return entity === undefined ? [] : givenBy(entity, key, rows);
  };
  const added = entities.flatMap((e) => e.added.flatMap(({ key }) => at(e.entity, key)));
  const left = entities.flatMap((e) =>
    e.left.flatMap(({ reason, rows: keys }) =>
      keys.flatMap((key) =>
        at(e.entity, key).map((row): Said => ({ row, why: reason, action: "" })),
      ),
    ),
  );
  const failed = entities.flatMap((e) =>
    e.problems.flatMap(({ reason, action, rows: keys }) =>
      keys.flatMap((key) => at(e.entity, key).map((row): Said => ({ row, why: reason, action }))),
    ),
  );
  return before.lists.map(({ name, rows: mine }) => {
    const here = ({ row }: Said) => row.list === name;
    const there = mine.flatMap((r) =>
      r.outcome.kind === "left" ? [{ name: r.name, why: r.outcome.why }] : [],
    );
    return {
      name,
      added: [...new Set(added.filter((r) => r.list === name).map((r) => r.name))],
      left: once([...there, ...left.filter(here).map(({ row, why }) => ({ name: row.name, why }))]),
      failed: once(
        failed.filter(here).map(({ row, why, action }) => ({ name: row.name, why, action })),
      ),
      waiting: mine.filter(isWaiting).length,
    };
  });
}

const csvOf = (added: readonly AddedRecord[]): string =>
  [["table", "record", "sys_id"], ...added.map((a) => [a.table, a.key, a.sysId])]
    .map((cells) => `${cells.map((c) => `"${c.replaceAll('"', '""')}"`).join(",")}\n`)
    .join("");

export async function loadLists(
  deps: LoadListsDependencies,
  query: LoadListsQuery,
): Promise<LoadedLists> {
  if (!query.confirm) throw new LoadConfirmationRequiredError();
  const before = await compareLists(deps, query);
  const { entities, modules, pack, client } = before;
  const rows = sentRows(
    entities,
    before.lists.flatMap((l) => l.rows.filter(isSent)),
  );
  const templates = templatesOf(entities, rows);
  const { domain, confirm, joins, signal, loading } = query;
  const result = await loadData(
    {
      packs: deps.packs,
      importer: deps.importer,
      templates: {
        parse: deps.templates.parse,
        tracked: async () => false,
        read: async (_directory, file) => templates.get(file) ?? null,
      },
    },
    {
      ...{ pack, domain, confirm, joins, signal, kept: modules, modules },
      source: { kind: "directory", directory: "" },
      known: knownTo(entities, rows),
      ...(loading === undefined ? {} : { loading }),
    },
  );
  const added = result.entities.flatMap((load) => {
    const table = entities.find((e) => e.entity === load.entity)?.target ?? "";
    return load.added.map(({ key, sysId }) => ({ table, key, sysId }));
  });
  const files = new Map([["added.csv", csvOf(added)]]);
  const name = `${pack}-added-${query.at}`;
  return {
    before,
    lists: byList(before, result),
    added,
    folder: added.length === 0 ? null : await deps.clients.make(deps.folder, client, name, files),
    complete: result.complete,
  };
}
