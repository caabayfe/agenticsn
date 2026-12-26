import { readTemplates } from "../../data/application/validate-data";
import type { DataEntity } from "../../pack/domain/manifest-types";
import { countExisting, type ExistingCount, lookupOf } from "../domain/existing-records";
import type { InstallPlanDependencies, InstallQuery } from "./install-query";

// The client's rows that find a record already on the instance (ADR-0087), read by exact name and
// one entity at a time. Only for a client's data: the demo's names are fictional.
export async function plannedExisting(
  deps: InstallPlanDependencies,
  query: InstallQuery,
  entities: readonly (DataEntity & { readonly module: string })[],
): Promise<{ readonly existing?: readonly ExistingCount[] }> {
  const reader = deps.existing;
  if (reader === undefined || query.source.kind !== "directory") return {};
  const looked = entities.filter((e) => lookupOf(e) !== null);
  const templates = await readTemplates(deps, { pack: query.pack, source: query.source }, looked);
  const existing: ExistingCount[] = [];
  for (const entity of looked) {
    const at = lookupOf(entity);
    const template = templates.get(entity.entity);
    const column = template?.columns.indexOf(entity.key[0] ?? "") ?? -1;
    if (at === null || template === undefined || column < 0 || template.rows.length === 0) continue;
    const keys = template.rows.map((row) => (row[column] ?? "").trim());
    const asked = keys.filter((k) => k !== "");
    const read = await reader.find(at.table, at.field, asked, query.signal);
    existing.push(countExisting({ pack: query.pack, ...entity }, keys, read));
  }
  return existing.length === 0 ? {} : { existing };
}
