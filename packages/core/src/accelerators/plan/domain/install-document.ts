import { fitUpdateSetName } from "../../../kernel/update-set-name";
import { isFormFieldFact, isListFact } from "../../layouts/domain/ensure";
import { actionsSection, actionsSummary } from "./install-actions";
import {
  componentNotes,
  dataSection,
  deletionsSection,
  demoSettingsNote,
  fieldsSection,
  leftoverSections,
  requirementsSection,
  selectionFlags,
  selectionText,
  storeChanges,
  table,
  upgrades,
} from "./install-document-sections";
import type {
  InstallPlan,
  InstallRecord,
  InstallStepRecord,
  PlannedComponent,
} from "./install-plan";
import { settingsSection, settingsSummary } from "./install-settings-section";
import { installedResult, leftOutModules } from "./refused-components";
import { setupJobs, setupNext, setupSection, setupSummary } from "./setup-jobs";

// The install plan and report as Markdown, written for the platform admin who approves the
// install (ADR-0038, item 3). Pure.

const ACTION: Readonly<Record<PlannedComponent["action"], string>> = {
  none: "nothing (already active)",
  activate: "**activate**",
  install: "**install**",
  upgrade: "**upgrade**",
  blocked: "**blocked**",
};

// The data the install loads, in the summary's words.
const dataChange = (source: InstallPlan["data"]["source"], rows: number) =>
  source === "none"
    ? "no data loaded"
    : `${rows} ${source === "demo" ? "fictional demo" : "customer"} data row(s) loaded`;

function summary(plan: InstallPlan): string[] {
  const activations = plan.components.filter((c) => c.action === "activate").length;
  const installed = storeChanges(plan);
  const rows = plan.data.entities.reduce((n, e) => n + e.rows, 0);
  const files = plan.modules.reduce((n, m) => n + m.files.length, 0);
  const listed = plan.modules.some((m) => m.deletions.length > 0)
    ? 'those listed under "Records the modules delete" (the pack\'s own) and '
    : "";
  return [
    `# Install plan: ${plan.pack} ${plan.version} on ${plan.instance.name}`,
    "",
    `- **Plan id:** \`${plan.planId}\``,
    `- **Instance:** ${plan.instance.name} (${plan.instance.kind})`,
    `- **Selection:** ${selectionText(plan)}: ${plan.modules.map((m) => m.id).join(", ")}`,
    ...(plan.licences === undefined
      ? []
      : [`- **Licences stated:** ${plan.licences.join(", ")} (ADR-0059)`]),
    ...setupSummary(setupJobs(plan.modules)),
    ...settingsSummary(plan),
    ...actionsSummary(plan),
    `- **Changes:** ${activations} component(s) activated${installed}; ${plan.modules.length} module(s) delivered from ${files} source file(s), each into its own update set; ${dataChange(plan.data.source, rows)}`,
    "",
    `**It will not:** delete a record other than ${listed}the form element of a field a module no longer adds, change a record the plan does not list, write to a test or production instance, move, commit or cancel an update set, or complete an update set the plan does not list. Customizations are promoted with the platform's own update set process.`,
  ];
}

// What the components section says of demo data: only an application the plan marks loads its own
// (--demo, ADR-0048).
const demoDataLine = (plan: InstallPlan): string =>
  plan.components.some((c) => c.demoData === true)
    ? "demo data loads only with the applications marked *install with its demo data*"
    : "no application's demo data is loaded";

function components(plan: InstallPlan): string[] {
  return [
    "## 1. Platform components",
    "",
    `Installed through the platform's own installer, one at a time, waiting for each to finish. Activating a plugin usually cannot be undone; ${demoDataLine(plan)}.`,
    "",
    ...componentNotes(plan),
    ...table(
      ["Component", "Kind", "Needed by", "On the instance", "The install will"],
      plan.components.map((c) => [
        `\`${c.id}\``,
        c.kind,
        c.modules.join(", "),
        `${c.state}${c.version === null ? "" : ` ${c.version}`}`,
        `${c.demoData === true ? "**install with its demo data**" : ACTION[c.action]}${c.action === "none" ? "" : `: ${c.reason}`}`,
      ]),
    ),
    "",
    ...(plan.instance.kind === "development"
      ? [
          "**Test execution.** The install turns on ATF test execution (`sn_atf.runner.enabled`, `sn_atf.schedule.enabled`) where it is off, so the pack's tests run. The change goes into an update set of its own, `snagentic: ATF test execution (development only)`, set to *ignore*: it is never promoted to test or production (ADR-0047).",
          "",
        ]
      : []),
    ...fieldsSection(plan.fields),
  ];
}

function modules(plan: InstallPlan): string[] {
  const adoptions = plan.modules.flatMap((m) => m.adoptions.map((a) => ({ ...a, module: m.id })));
  return [
    "## 2. Customizations, by module",
    "",
    "Each module is built from its Fluent source, validated, planned against the instance and pushed into the update set named below (one child per scope), then checked: every record must be captured and applied as built.",
    "",
    ...demoSettingsNote(plan),
    ...table(
      ["Module", "Update set", "Source files", "Projects"],
      plan.modules.map((m) => [
        m.id,
        fitUpdateSetName(`snagentic: ${m.label}`),
        String(m.files.length),
        [...new Set(m.files.map((f) => f.split("/").slice(0, 2).join("/")))].join(", "),
      ]),
    ),
    ...skippedSection(plan),
    ...requirementsSection(plan),
    ...promotionOrder(plan),
    "",
    "**Out-of-box records changed** (an upgrade skips a customized record: review each):",
    "",
    ...table(
      ["Module", "Record", "What changes"],
      adoptions.map((a) => [
        a.module,
        `${a.table} ${a.sysId}`,
        a.whenAbsent === "create" ? `${a.note} (created where the instance lacks it)` : a.note,
      ]),
    ),
    ...layouts(plan),
    ...formFields(plan),
    ...deletionsSection(plan),
    ...leftoverSections(plan),
    ...setupSection(setupJobs(plan.modules)),
    ...settingsSection(plan),
    ...actionsSection(plan),
  ];
}

// Selected modules the install leaves out, and why: install the component, then run it again.
function skippedSection(plan: InstallPlan): string[] {
  if (plan.skipped.length === 0) return [];
  return [
    "",
    "**Skipped modules** (each needs a component the install cannot install or a licence `--licences` does not state, or depends on such a module: nothing of theirs is pushed or loaded):",
    "",
    ...table(
      ["Module", "Why"],
      plan.skipped.map((m) => [m.id, m.reason]),
    ),
  ];
}

// Facts about layouts the modules add to (ADR-0042): found by table and view when each module is
// delivered, after any plugin activation; a list already there is left as it is.
function layouts(plan: InstallPlan): string[] {
  const facts = plan.modules.flatMap((m) =>
    m.ensures.filter(isListFact).map((f) => ({ ...f, module: m.id })),
  );
  if (facts.length === 0) return [];
  return [
    "",
    "**Layouts the modules add to**, found by table and view when each module is delivered; a list already there is left as it is, and a layout the client customized stops for review:",
    "",
    ...table(
      ["Module", "Table and view", "Adds", "Why"],
      facts.map((f) => [f.module, `${f.table}, ${f.view}`, `related list ${f.list}`, f.note]),
    ),
  ];
}

// Fields the modules put on forms they do not own (ADR-0042 form_field).
function formFields(plan: InstallPlan): string[] {
  const facts = plan.modules.flatMap((m) =>
    m.ensures.filter(isFormFieldFact).map((f) => ({ ...f, module: m.id })),
  );
  if (facts.length === 0) return [];
  return [
    "",
    "**Fields the modules add to forms**, found by table, view and section when each module is delivered. Each section is restated whole as the instance holds it then, the client's own fields kept, with the module's field added; a field already on the form is left where it is, and a section the instance lacks is skipped. An update set holding a section replaces that section where it is committed: install the accelerator on each instance rather than moving these update sets by hand.",
    "",
    ...table(
      ["Module", "Table and view", "Section", "Adds", "Why"],
      facts.map((f) => [
        f.module,
        `${f.table}, ${f.view}`,
        f.section === "" ? "(first)" : f.section,
        f.after === "" ? f.field : `${f.field} after ${f.after}`,
        f.note,
      ]),
    ),
  ];
}

// The pack's earlier update sets still in progress are completed first (ADR-0038, section 6):
// with a record in two sets, the one committed last on the target wins.
function promotionOrder(plan: InstallPlan): string[] {
  if (plan.earlierSets.length === 0) return [];
  const rows = [
    ...plan.earlierSets.map((s) => [s.name, "completed by the install, before the first push"]),
    // Modules already installed go into the upgrade set, new ones into their own: the run
    // decides which, from the working branch.
    [
      `snagentic: ${plan.pack} ${plan.version} upgrade (modules already installed), then each new module's update set`,
      "this install",
    ],
  ];
  return [
    "",
    "**Update sets, in promotion order.** Earlier installs of this pack left these update sets in progress. The install completes them (their scope children follow) so they are promoted before this install's, and the newer version of a record wins. Promote them in this order:",
    "",
    ...table(
      ["#", "Update set", "Made by"],
      rows.map(([name = "", by = ""], i) => [String(i + 1), name, by]),
    ),
  ];
}

function risks(plan: InstallPlan): string[] {
  return [
    "## 4. Risks and recovery",
    "",
    "- **Timeouts.** A component install that loses its answer is followed on the instance, never requested twice. A module push that times out is planned again against the instance, so nothing is loaded twice.",
    "- **Resume.** Run the same command with the same plan id: finished steps are skipped (active components, modules the instance already holds, rows unchanged). A licensed component the instance refuses while the install runs leaves out the modules that need it, named in the report, and the install goes on: run it again once the instance is entitled.",
    `- **Cannot be undone by the install:** component activations${upgrades(plan) ? " and store application upgrades" : ""}. Records it created can be removed through a follow-up change, reviewed like any other.`,
    ...(plan.warnings.length === 0
      ? []
      : ["", "**Warnings:**", "", ...plan.warnings.map((w) => `- ${w.text}`)]),
    ...(plan.problems.length === 0
      ? []
      : [
          "",
          "**Blocking problems (the install refuses until they are fixed):**",
          "",
          ...plan.problems.map((p) => `- ${p}`),
        ]),
    "",
    "## 5. Approval",
    "",
    plan.problems.length === 0
      ? `Approve by running: \`snagentic accelerator install ${plan.pack} ${plan.instance.name} ${selectionFlags(plan)}--confirm ${plan.planId}\``
      : "Not approvable: fix the blocking problems, then plan again.",
    "",
    `Built from mirror commit \`${plan.basis.mirrorCommit.slice(0, 12)}\`; any change on the instance or in the pack makes a new plan id.`,
  ];
}

export function installPlanDocument(plan: InstallPlan): string {
  return [
    ...summary(plan),
    "",
    ...components(plan),
    "",
    ...modules(plan),
    "",
    ...dataSection(plan),
    "",
    ...risks(plan),
    "",
  ].join("\n");
}

const OUTCOME: Readonly<Record<InstallStepRecord["outcome"], string>> = {
  done: "done",
  skipped: "skipped",
  stopped: "**stopped**",
};

// What an install did, step by step, for the plan the admin approved.
export function installReportDocument(
  plan: InstallPlan,
  record: InstallRecord,
  stopped: InstallStepRecord | null,
): string {
  const total = record.steps.reduce((n, s) => n + s.seconds, 0);
  const left = new Set(leftOutModules(record));
  const setup = stopped === null ? setupJobs(plan.modules.filter((m) => !left.has(m.id))) : [];
  return [
    `# Install report: ${plan.pack} ${plan.version} on ${plan.instance.name}`,
    "",
    `- **Approved plan:** \`${record.planId}\` (plan.md in this folder), started ${record.startedAt}`,
    `- **Result:** ${stopped === null ? installedResult(record) : `stopped at ${stopped.step}: run the same command with --confirm ${record.planId} to resume`}`,
    `- **Time:** ${Math.round(total)} s across ${record.steps.length} step(s)`,
    "",
    ...table(
      ["Step", "Outcome", "Detail", "Seconds"],
      record.steps.map((s) => [s.step, OUTCOME[s.outcome], s.detail, String(s.seconds)]),
    ),
    ...requirementsSection(plan),
    "",
    ...setupNext(setup),
  ].join("\n");
}
