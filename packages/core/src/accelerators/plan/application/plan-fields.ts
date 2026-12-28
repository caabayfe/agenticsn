import type { DataDomain } from "../../data/domain/data-domain";
import { checkFields } from "../../pack/application/check-fields";
import type { Manifest } from "../../pack/domain/manifest-types";
import { afterActivation, fieldIssues, requiredFields } from "../../pack/domain/required-fields";
import type { InstallPlanDependencies } from "./install-query";
import { domainModules } from "./plan-data";

// The selected modules' platform fields against the mirror; none checked before its first pull.
export async function plannedFields(
  deps: InstallPlanDependencies,
  manifest: Manifest,
  selected: readonly string[],
  instance: string,
  facts: { readonly activated: ReadonlySet<string>; readonly domain: DataDomain },
) {
  const { activated, domain } = facts;
  const modules = domainModules(
    manifest.capabilities.filter((c) => selected.includes(c.id)),
    domain,
  );
  if (!modules.some((m) => requiredFields(m).length > 0)) {
    return { fields: [], problems: [], warnings: [] };
  }
  if (!(await deps.schema.ready())) {
    const problem = `pull ${instance} first: the mirror holds no tables, so the fields the modules read cannot be checked`;
    return { fields: [], problems: [problem], warnings: [] };
  }
  const fields = afterActivation(await checkFields(modules, deps.schema), activated);
  return { fields, ...fieldIssues(fields) };
}
