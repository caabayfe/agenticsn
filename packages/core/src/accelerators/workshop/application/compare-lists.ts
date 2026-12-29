// A client's lists against their instance (ADR-0092, decision 6): what a load would add, what is
// there already, and what a person has to decide. It reads the instance and writes nothing there.
import { compareData } from "../../data/application/compare-data";
import type { DataRow, ModuleEntity, RowState } from "../../data/domain/compare-rows";
import type { InstanceRecords } from "../../data/ports";
import { manifestOf } from "../../pack/application/check-pack";
import { dataOrder } from "../../pack/domain/capability-graph";
import type { InstalledModules } from "../../pack/ports";
import type { ClientAnswers } from "../domain/answers";
import { checkAnswers } from "../domain/check-answers";
import { listWrites } from "../domain/data-files";
import {
  type ListKind,
  type ListRowWrites,
  type LoadRow,
  listKind,
  loadRows,
  namesUsed,
} from "../domain/list-load";
import type { Workshop } from "../domain/workshop";
import {
  type ClientQuery,
  clientAnswers,
  keepAnswers,
  type WorkshopDependencies,
} from "./client-workshop";

export interface CompareDependencies extends WorkshopDependencies {
  readonly records: InstanceRecords;
  readonly installed: InstalledModules;
}

export interface ListsQuery extends ClientQuery {
  readonly instance: string;
  // User IDs of people who share an email with somebody in ServiceNow and are not them.
  readonly distinct: readonly string[];
  readonly signal: AbortSignal;
}

interface ComparedList {
  readonly name: string;
  readonly kind: ListKind;
  // The module that takes its rows, where it is not installed.
  readonly module: string | null;
  readonly rows: readonly LoadRow[];
  // How many rows the client gave, whatever the list's kind.
  readonly given: number;
}

export interface ComparedLists {
  readonly client: string;
  readonly pack: string;
  readonly lists: readonly ComparedList[];
  readonly entities: readonly ModuleEntity[];
  // The modules a load goes through.
  readonly modules: readonly string[];
}

// The names the rows use, by the entity their list adds.
const byEntity = (
  workshop: Workshop,
  used: ReadonlyMap<string, readonly string[]>,
): ReadonlyMap<string, readonly string[]> =>
  new Map(
    [...used].flatMap(([list, names]) => {
      const file = workshop.lists.find((l) => l.name === list)?.writes[0]?.file;
      return file === undefined ? [] : [[file, names] as const];
    }),
  );

const rowsByFile = (writes: readonly ListRowWrites[]): Map<string, DataRow[]> => {
  const rows = new Map<string, DataRow[]>();
  for (const { file, row } of writes.flatMap((w) => w.writes)) {
    rows.set(file, [...(rows.get(file) ?? []), row]);
  }
  return rows;
};

// The lists checked as if ServiceNow had every name they use, or with the names it has.
function read(workshop: Workshop, said: ClientAnswers, known: ClientAnswers["known"]) {
  const checked = checkAnswers(workshop, { ...said, known }, false);
  const { writes, open } = listWrites(workshop, checked);
  return { lists: checked.lists, open: [...checked.open, ...open], writes };
}

export async function compareLists(
  deps: CompareDependencies,
  query: ListsQuery,
): Promise<ComparedLists> {
  const { pack, client, said } = await clientAnswers(deps, query);
  const { workshop } = pack;
  const manifest = await manifestOf(deps.packs, pack.pack);
  const real = manifest.capabilities.filter((c) => c.demo !== true).map((c) => c.id);
  const there = await deps.installed.installedModules(pack.pack, query.instance);
  const modules = real.filter((id) => there.some(({ module }) => module === id));
  const [all, entities] = [dataOrder(manifest, real), dataOrder(manifest, modules)];

  const used = namesUsed(workshop, said);
  const hoped = read(workshop, said, Object.fromEntries(used));
  const { distinct, signal } = query;
  const compared = await compareData(deps.records, {
    ...{ pack: pack.pack, entities, distinct, signal },
    rows: rowsByFile(hoped.writes),
    names: byEntity(workshop, used),
  });
  const known = Object.fromEntries(
    [...used].map(([list, names]) => {
      const file = workshop.lists.find((l) => l.name === list)?.writes[0]?.file ?? "";
      const found = names.flatMap(
        (n) => compared.named.get(file)?.get(n.toLowerCase())?.name ?? [],
      );
      return [list, [...new Set(found)]] as const;
    }),
  );
  // The page then takes these names as they are.
  await keepAnswers(deps, { pack, client, said: { ...said, known } });

  const strict = read(workshop, said, known);
  const states = statesByRow(hoped.writes, compared.states);
  const kinds = new Map(workshop.lists.map((l) => [l.name, listKind(l, all, entities)] as const));
  const adds = hoped.writes.filter((w) => kinds.get(w.list) === "add");
  const rows = loadRows(
    workshop,
    strict,
    adds,
    (write) => states.get(write.row) ?? { kind: "unread" },
  );
  return {
    ...{ client, pack: pack.pack, entities, modules },
    lists: workshop.lists.map((list) => ({
      name: list.name,
      kind: kinds.get(list.name) ?? "hand",
      module: all.find((e) => e.entity === list.writes[0]?.file)?.module ?? null,
      rows: rows.filter((row) => row.list === list.name),
      given: said.lists[list.name]?.length ?? 0,
    })),
  };
}

// The state of each row of the data files: compared in the order they were made.
function statesByRow(
  writes: readonly ListRowWrites[],
  states: ReadonlyMap<string, readonly RowState[]>,
): ReadonlyMap<DataRow, RowState> {
  const files = rowsByFile(writes);
  return new Map(
    [...files].flatMap(([file, rows]) =>
      rows.map((row, i) => [row, states.get(file)?.[i] ?? { kind: "unread" as const }] as const),
    ),
  );
}
