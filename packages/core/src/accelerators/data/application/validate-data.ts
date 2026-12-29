import { manifestOf } from "../../pack/application/check-pack";
import { chooseModules } from "../../pack/application/choose";
import { dataOrder } from "../../pack/domain/capability-graph";
import type { Selection } from "../../pack/domain/choice";
import { demoModules } from "../../pack/domain/demo-modules";
import type { DataEntity } from "../../pack/domain/manifest-types";
import { demoPath } from "../../pack/domain/pack-layout";
import type { InstalledModules, PackSource } from "../../pack/ports";
import { type DataDomain, domainEntity } from "../domain/data-domain";
import { TrackedDataError } from "../domain/errors";
import {
  ALREADY_THERE,
  alreadyThere,
  type Template,
  type TemplateReport,
  validateTemplates,
} from "../domain/templates";
import type { DataTemplates } from "../ports";

// Where the templates come from: a customer's directory outside git, or the pack's own
// fictional demo set (modules/<module>/data/demo/, ADR-0038). An install whose selection has no
// data to choose a source for names none: it reads no template.
export type DataSource =
  | { readonly kind: "directory"; readonly directory: string }
  | { readonly kind: "demo" }
  | { readonly kind: "none" };

export interface DataQuery extends Selection {
  readonly pack: string;
  readonly source: DataSource;
  // The instance's domains, when a load is planned for one: without it the templates are checked
  // as the pack declares them (spec 011, section 15).
  readonly domain?: DataDomain;
  // The modules of the selection an install plan keeps, when the caller has chosen them: a
  // module the plan leaves out or skips loads no data, so its file is not asked for.
  readonly kept?: readonly string[];
  // The instance loaded into, for a process that follows what is installed there (ADR-0084).
  readonly installedOn?: string;
  // What the rows may name without a row of its own, because the instance has it (ADR-0092).
  readonly known?: ReadonlyMap<string, readonly string[]>;
}

// The templates of a selection's entities, by entity, from the query's source.
export async function readTemplates(
  deps: { readonly packs: PackSource; readonly templates: DataTemplates },
  query: DataQuery,
  entities: readonly (DataEntity & { readonly module: string })[],
): Promise<Map<string, Template>> {
  const templates = new Map<string, Template>();
  const files = query.source.kind === "demo" ? await deps.packs.files(query.pack) : null;
  for (const entity of entities) {
    const text = files?.get(demoPath(entity.module, entity.file));
    const template =
      query.source.kind === "directory"
        ? await deps.templates.read(query.source.directory, entity.file)
        : text === undefined
          ? null
          : deps.templates.parse(text);
    if (template !== null) templates.set(entity.entity, template);
  }
  return templates;
}

// A customer's directory holds no demo module's data: an install with --data leaves those
// modules out (ADR-0048), so the check before it asks for the same files and no more.
const withoutDemo = (source: DataSource, selected: readonly string[], demo: ReadonlySet<string>) =>
  source.kind === "demo" ? selected : selected.filter((id) => !demo.has(id));

// Checks a data set's templates against the pack's data entities, without an instance
// (ADR-0026, item 3: the same check runs before any load, and stands alone for test and
// production, which snagentic never loads).
export async function validateData(
  deps: {
    readonly packs: PackSource;
    readonly templates: DataTemplates;
    readonly workspace?: InstalledModules;
  },
  query: DataQuery,
): Promise<TemplateReport & { readonly selected: readonly string[] }> {
  const manifest = await manifestOf(deps.packs, query.pack);
  if (query.source.kind === "directory" && (await deps.templates.tracked(query.source.directory))) {
    throw new TrackedDataError(query.source.directory);
  }
  const demo = query.source.kind === "demo";
  const { capabilities } = await chooseModules(deps.workspace, manifest, {
    ...query,
    demo,
    instance: query.installedOn,
  });
  const selected = query.kept ?? withoutDemo(query.source, capabilities, demoModules(manifest));
  const domain = query.domain;
  const ordered = dataOrder(manifest, selected);
  const entities = domain === undefined ? ordered : ordered.map((e) => domainEntity(e, domain));
  const templates = await readTemplates(deps, query, entities);
  const known =
    query.known ??
    (query.source.kind === "directory"
      ? alreadyThere(await deps.templates.read(query.source.directory, ALREADY_THERE))
      : undefined);
  return { selected, ...validateTemplates(entities, templates, known) };
}
