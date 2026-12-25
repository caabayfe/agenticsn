import { manifestOf } from "../../pack/application/check-pack";
import { dataOrder } from "../../pack/domain/capability-graph";
import type { DataEntity } from "../../pack/domain/manifest-types";
import type { InstalledModules, PackSource } from "../../pack/ports";
import { type DataDomain, domainRow } from "../domain/data-domain";
import { LoadConfirmationRequiredError, TemplatesInvalidError } from "../domain/errors";
import { type RowFailure, type RowProblem, rowProblems } from "../domain/row-problems";
import { stagingRow, type Template } from "../domain/templates";
import type { DataTemplates, ImportSetWriter, ImportStatus } from "../ports";
import { type DataQuery, readTemplates, validateData } from "./validate-data";

export interface EntityLoad {
  readonly entity: string;
  readonly counts: Readonly<Record<ImportStatus, number>>;
  // Business keys of the rows the instance did not take: never other field values (ASR-08).
  readonly failed: readonly string[];
  // Why they were not taken, by reason, with what to do: names columns, never values.
  readonly problems: readonly RowProblem[];
}

export interface LoadResult {
  readonly entities: readonly EntityLoad[];
  // The load stopped after an entity with failed rows; later entities were not loaded.
  readonly stopped: boolean;
}

const EMPTY: Record<ImportStatus, number> = {
  inserted: 0,
  updated: 0,
  ignored: 0,
  skipped: 0,
  error: 0,
};

async function loadEntity(
  importer: ImportSetWriter,
  entity: DataEntity,
  template: Template,
  domain: DataDomain,
  signal: AbortSignal,
): Promise<EntityLoad> {
  const counts = { ...EMPTY };
  const failures: RowFailure[] = [];
  const index = (column: string) => template.columns.indexOf(column);
  for (const row of template.rows) {
    signal.throwIfAborted();
    const sent = domainRow(entity, domain, template.columns, row);
    const values = stagingRow(entity.table, sent.columns, sent.row);
    const { status, message = "" } = await importer.post(entity.table, values, signal);
    counts[status] += 1;
    if (status === "error" || status === "skipped") {
      const key = entity.key.map((k) => (row[index(k)] ?? "").trim()).join(" / ");
      failures.push({ key, status, message });
    }
  }
  const failed = failures.map((f) => f.key);
  return { entity: entity.entity, counts, failed, problems: rowProblems(entity, failures) };
}

// Loads a pack's data templates through its import set tables, on a development instance
// (ADR-0026, item 3): validated first (nothing loads until every template passes), then each
// entity in load order, stopping after the first entity with rows the instance did not take.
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
    const load = await loadEntity(deps.importer, entity, template, query.domain, query.signal);
    loads.push(load);
    if (load.failed.length > 0) return { entities: loads, stopped: true };
  }
  return { entities: loads, stopped: false };
}
