import { manifestOf } from "../../pack/application/check-pack";
import { dataOrder } from "../../pack/domain/capability-graph";
import type { DataEntity } from "../../pack/domain/manifest-types";
import type { InstalledModules, PackSource } from "../../pack/ports";
import { MEMBERS, saidYes } from "../domain/compare-rows";
import { type DataDomain, domainRow } from "../domain/data-domain";
import { LoadConfirmationRequiredError, TemplatesInvalidError } from "../domain/errors";
import {
  type RowFailure,
  type RowProblem,
  type RowsLeft,
  rowProblems,
  rowsLeft,
} from "../domain/row-problems";
import { confirmedRow, demoRow, stagingRow, type Template } from "../domain/templates";
import type { DataTemplates, ImportSetWriter, ImportStatus } from "../ports";
import { type DataQuery, readTemplates, validateData } from "./validate-data";

export interface EntityLoad {
  readonly entity: string;
  // `left` counts apart from `error`: the platform calls both an error.
  readonly counts: Readonly<Record<ImportStatus, number>>;
  // The records this load created, by business key: what a person removes to undo it, because
  // snagentic deletes none (ADR-0092).
  readonly added: readonly { readonly key: string; readonly sysId: string }[];
  // Rows that would change what the client has: a person decides them, and the load goes on.
  readonly left: readonly RowsLeft[];
  // Business keys of the rows the instance did not take: never other field values (ASR-08).
  readonly failed: readonly string[];
  // Why they were not taken, by reason, with what to do: names columns, never values.
  readonly problems: readonly RowProblem[];
}

export interface LoadResult {
  readonly entities: readonly EntityLoad[];
  // Every row was taken or left to a person. A row the instance refused stops no other.
  readonly complete: boolean;
}

const EMPTY: Record<ImportStatus, number> = {
  inserted: 0,
  updated: 0,
  ignored: 0,
  skipped: 0,
  error: 0,
};

interface Origin {
  readonly domain: DataDomain;
  readonly demo: boolean;
  readonly joins: readonly string[];
}

async function loadEntity(
  importer: ImportSetWriter,
  entity: DataEntity,
  template: Template,
  { domain, demo, joins }: Origin,
  signal: AbortSignal,
): Promise<EntityLoad> {
  const counts = { ...EMPTY };
  const failures: RowFailure[] = [];
  const added: { key: string; sysId: string }[] = [];
  const index = (column: string) => template.columns.indexOf(column);
  for (const row of template.rows) {
    signal.throwIfAborted();
    const sent = domainRow(entity, domain, template.columns, row);
    const staged = stagingRow(entity.table, sent.columns, sent.row);
    const key = entity.key.map((k) => (row[index(k)] ?? "").trim()).join(" / ");
    const confirmed = entity.target === MEMBERS && saidYes(joins, key);
    const marked = confirmed ? confirmedRow(staged) : staged;
    const values = demo ? demoRow(marked) : marked;
    const { status, sysId, message = "" } = await importer.post(entity.table, values, signal);
    counts[status] += 1;
    if (status === "inserted") added.push({ key, sysId });
    if (status === "error" || status === "skipped") failures.push({ key, status, message });
  }
  const { left, failed } = rowsLeft(failures);
  counts.error = failed.filter((f) => f.status === "error").length;
  counts.skipped = failed.length - counts.error;
  return {
    entity: entity.entity,
    counts,
    added,
    left,
    failed: failed.map((f) => f.key),
    problems: rowProblems(entity, failed),
  };
}

// Loads a pack's data templates through its import set tables, on a development instance
// (ADR-0026, item 3): validated first (nothing loads until every template passes), then each
// entity in load order. A client's own rows only add: the pack's loaders leave a record that is
// there as it is, and only the pack's demo rows, marked here, update what the pack created
// (ADR-0092). A row the instance refuses stops no other: loading again adds what is missing.
export async function loadData(
  deps: {
    readonly packs: PackSource;
    readonly templates: DataTemplates;
    readonly importer: ImportSetWriter;
    readonly workspace?: InstalledModules;
  },
  query: DataQuery & {
    readonly domain: DataDomain;
    readonly confirm: boolean;
    readonly signal: AbortSignal;
    // Told before each entity that has rows, and how many it has.
    readonly loading?: (entity: string, rows: number) => void;
    // The rows a person said yes to: somebody who is there already joins a team of the load.
    readonly joins?: readonly string[];
  },
): Promise<LoadResult> {
  if (!query.confirm) throw new LoadConfirmationRequiredError();
  const report = await validateData(deps, query);
  const problems = report.entities.reduce((n, e) => n + e.problems.length, 0);
  if (!report.passed) throw new TemplatesInvalidError(query.pack, problems);
  const manifest = await manifestOf(deps.packs, query.pack);
  const entities = dataOrder(manifest, report.selected);
  const templates = await readTemplates(deps, query, entities);
  const loads: EntityLoad[] = [];
  for (const entity of entities) {
    const template = templates.get(entity.entity);
    if (template === undefined) continue;
    if (template.rows.length > 0) query.loading?.(entity.entity, template.rows.length);
    const { domain, joins = [] } = query;
    const origin = { domain, joins, demo: query.source.kind === "demo" };
    loads.push(await loadEntity(deps.importer, entity, template, origin, query.signal));
  }
  return { entities: loads, complete: loads.every((l) => l.failed.length === 0) };
}
