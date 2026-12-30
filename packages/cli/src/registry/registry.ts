import { acceleratorAdd } from "./accelerator-add";
import { acceleratorCheck } from "./accelerator-check";
import { acceleratorChecklist } from "./accelerator-checklist";
import { acceleratorDescribe } from "./accelerator-describe";
import { acceleratorInstall } from "./accelerator-install";
import { acceleratorList } from "./accelerator-list";
import { acceleratorLoad } from "./accelerator-load";
import { acceleratorStatus } from "./accelerator-status";
import { acceleratorValidateData } from "./accelerator-validate-data";
import { adopt } from "./adopt";
import { advise } from "./advise";
import { agentInstall } from "./agent-install";
import { appsInstall } from "./apps-install";
import { appsUpdate } from "./apps-update";
import { authLogin } from "./auth-login";
import { authLogout } from "./auth-logout";
import { check } from "./check";
import { describe } from "./describe";
import { docsBuild } from "./docs-build";
import { docsCensus } from "./docs-census";
import { docsCheck } from "./docs-check";
import { docsImpact } from "./docs-impact";
import { docsPin } from "./docs-pin";
import { docsQuestions } from "./docs-questions";
import { docsServe } from "./docs-serve";
import { docsVideo } from "./docs-video";
import { doctor } from "./doctor";
import { find } from "./find";
import { fluentKeys } from "./fluent-keys";
import { init } from "./init";
import { instanceAdd } from "./instance-add";
import { instanceList } from "./instance-list";
import { instanceRemove } from "./instance-remove";
import { integrate } from "./integrate";
import { onboard } from "./onboard";
import { planPush } from "./plan-push";
import { pluginsActivate } from "./plugins-activate";
import { pluginsList } from "./plugins-list";
import { pull } from "./pull";
import { push } from "./push";
import { queryAggregate } from "./query-aggregate";
import { queryRecord } from "./query-record";
import { querySchema } from "./query-schema";
import { queryTable } from "./query-table";
import { settingsSave } from "./settings-save";
import { settingsShow } from "./settings-show";
import { status } from "./status";
import { takeOver } from "./take-over";
import { updateSetsCollisions } from "./update-sets-collisions";
import { updateSetsExport } from "./update-sets-export";
import { updateSetsList } from "./update-sets-list";
import { updateSetsShow } from "./update-sets-show";
import { updateSetsTool } from "./update-sets-tool";
import { upgrade } from "./upgrade";
import type { UseCase } from "./use-case";
import { validate } from "./validate";
import { workshopCompare } from "./workshop-compare";
import { workshopExport } from "./workshop-export";
import { workshopFinish } from "./workshop-finish";
import { workshopImport } from "./workshop-import";
import { workshopLoad } from "./workshop-load";
import { workshopSave } from "./workshop-save";
import { workshopShow } from "./workshop-show";
import { workspaces } from "./workspaces";

// Every operation snagentic offers. Adding one here adds its CLI command and, when marked
// `mcp: true`, its MCP tool.
export const USE_CASES: readonly UseCase[] = [
  init,
  workspaces,
  settingsShow,
  settingsSave,
  instanceAdd,
  instanceList,
  instanceRemove,
  authLogin,
  authLogout,
  pull,
  integrate,
  status,
  find,
  queryTable,
  queryRecord,
  queryAggregate,
  querySchema,
  describe,
  advise,
  validate,
  fluentKeys,
  check,
  adopt,
  takeOver,
  planPush,
  push,
  agentInstall,
  updateSetsList,
  updateSetsShow,
  updateSetsCollisions,
  updateSetsExport,
  updateSetsTool,
  onboard,
  pluginsList,
  pluginsActivate,
  appsInstall,
  appsUpdate,
  acceleratorList,
  acceleratorCheck,
  acceleratorChecklist,
  acceleratorStatus,
  acceleratorDescribe,
  acceleratorAdd,
  acceleratorValidateData,
  acceleratorInstall,
  acceleratorLoad,
  workshopShow,
  workshopSave,
  workshopExport,
  workshopImport,
  workshopCompare,
  workshopLoad,
  workshopFinish,
  docsCensus,
  docsCheck,
  docsQuestions,
  docsImpact,
  docsPin,
  docsBuild,
  docsServe,
  docsVideo,
  doctor,
  upgrade,
];
