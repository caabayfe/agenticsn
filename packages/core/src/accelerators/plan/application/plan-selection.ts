import { requireDataSource } from "../../data/domain/data-choice";
import { checkPack, selectionOf } from "../../pack/application/check-pack";
import { chooseModules } from "../../pack/application/choose";
import { unknownProblems, waitingReasons } from "../../pack/domain/choice";
import { demoChoice } from "../../pack/domain/demo-modules";
import { licenceChoice } from "../../pack/domain/licences";
import type { Manifest } from "../../pack/domain/manifest-types";
import type { InstallPlanDependencies, InstallQuery } from "./install-query";
import { instanceFacts } from "./instance-facts";

const NOTHING_YET =
  "nothing to install: every module picked waits for one that is neither picked nor installed (see the modules left out)";

// The modules the plan keeps after the demo choice (ADR-0048), and the preflight of those only,
// against the mirror and the store's offer for their applications.
export async function plannedSelection(
  deps: InstallPlanDependencies,
  query: InstallQuery,
  manifest: Manifest,
) {
  const selection = selectionOf(query);
  const demo = query.source.kind === "demo";
  const {
    capabilities: all,
    unknown,
    waiting,
  } = await chooseModules(deps.workspace, manifest, {
    ...selection,
    demo,
    instance: query.instance.name,
  });
  requireDataSource(manifest, all, query.source.kind);
  const choice = demoChoice({
    manifest,
    selected: all,
    named: query.modules ?? [],
    demo,
    development: query.instance.kind === "development",
  });
  const licensed = licenceChoice({ manifest, selected: choice.kept, stated: query.licences });
  const chosen = licensed.kept;
  const { installed, ...facts } = await instanceFacts(deps, manifest, chosen, query);
  const check = await checkPack(
    deps,
    { modules: all, pack: query.pack, instance: query.instance, snagentic: query.snagentic },
    facts,
  );
  const checked = check.report ?? { problems: [], warnings: [], capabilities: [] };
  const report = {
    ...checked,
    capabilities: checked.capabilities.filter((c) => chosen.includes(c.id)),
  };
  const problems = [
    ...unknownProblems(unknown),
    ...(check.report === null
      ? [`pull ${query.instance.name} first: the mirror has no component inventory`]
      : []),
    ...choice.problems,
    ...licensed.problems,
    ...(all.length === 0 && waiting.length > 0 ? [NOTHING_YET] : []),
  ];
  const leftOut = [...waitingReasons(manifest, waiting), ...licensed.leftOut];
  return { selection, choice, licensed, leftOut, chosen, report, problems, installed };
}
