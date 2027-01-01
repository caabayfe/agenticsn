import { existingSection } from "./existing-records";
import type { InstallPlan, PlannedField } from "./install-plan";
import { table } from "./markdown-table";
import { wordsOf } from "./record-words";

// Sections of the install plan document (ADR-0038, item 2.1): the platform fields the modules
// read, the records they delete, and the data the install loads.

export { table };

function fieldAction(f: PlannedField): string {
  if (f.state === "after-activation") return `checked again once ${f.from ?? ""} is active`;
  if (f.whenMissing === "warn") return `install anyway: ${f.note ?? "the module works without it"}`;
  return "**blocked**: repair or activate the plugin that ships it, then pull";
}

const STATE: Readonly<Record<PlannedField["state"], string>> = {
  present: "present",
  missing: "missing",
  "no-table": "no table",
  "after-activation": "after activation",
};

// The platform fields the modules read (plan gap G13): a missing one blocks its module, unless
// the module declared it can do without. Present fields are only counted.
export function fieldsSection(planned: readonly PlannedField[]): string[] {
  const missing = planned.filter((f) => f.state !== "present");
  const present = planned.length - missing.length;
  if (planned.length === 0) return [];
  return [
    "**Platform fields the modules read**, checked against the mirror:",
    "",
    ...(missing.length === 0
      ? [`All ${present} field(s) are on the instance.`]
      : [
          ...table(
            ["Field", "Module", "On the instance", "Ships with", "The install will"],
            missing.map((f) => [
              `\`${f.table}.${f.field}\``,
              f.module,
              `**${STATE[f.state]}**`,
              f.from ?? "–",
              fieldAction(f),
            ]),
          ),
          "",
          `The other ${present} field(s) the modules read are on the instance.`,
        ]),
  ];
}

export function dataSection(plan: InstallPlan): string[] {
  return [
    "## 3. Data",
    "",
    `Loaded through each entity's import set after the modules, in dependency order. Every template is validated first and nothing loads until all pass. A row whose choice or reference does not resolve is rejected, not guessed. Loading again updates the same records: rows the pack owns (anchors) keep a fixed sys_id, other rows match on their business key.`,
    "",
    ...table(
      ["Entity", "Into", "Module", "Rows", "Matched on"],
      plan.data.entities.map((e) => [
        e.entity,
        e.target ?? "",
        e.module,
        String(e.rows),
        e.anchors ? "anchor sys_id, else business key" : "business key",
      ]),
    ),
    ...existingSection(plan.data.existing),
    ...domainNote(plan),
  ];
}

// Where the rows go on an instance that separates data by domain (spec 011, section 15).
function domainNote(plan: InstallPlan): string[] {
  const { domain, domainColumns } = plan.data;
  const columns = domainColumns.join(", ");
  if (domain.separated) {
    const mandatory =
      columns === "" ? "" : `; columns only domain separation uses are mandatory: ${columns}`;
    return ["", `Every row goes into the domain **${domain.name}**${mandatory}.`];
  }
  return columns === ""
    ? []
    : [
        "",
        `The instance does not separate data by domain: these columns are left out: ${columns}.`,
      ];
}

const marks = (of: readonly (string | false)[]) => {
  const said = of.filter((mark) => mark !== false);
  return said.length === 0 ? "" : ` (${said.join(", ")})`;
};

// ServiceNow's records the version changes, each with why; by their sys_id where it was not built.
export function theirsSection(plan: InstallPlan): string[] {
  const adopted = plan.modules.flatMap((m) =>
    m.adoptions.map((a) => ({ ...a, module: m.id, name: a.sysId, off: false, already: false })),
  );
  const created = new Set(adopted.filter((a) => a.whenAbsent === "create").map((a) => a.sysId));
  return [
    "",
    "**ServiceNow's records it changes** (an upgrade of ServiceNow skips a changed record: review each):",
    "",
    ...table(
      ["Module", "Table", "Record", "What changes and why"],
      (plan.changes?.theirs ?? adopted).map((r) => [
        r.module,
        r.table,
        r.name + marks([r.off && "switched off", r.already && "already done"]),
        created.has(r.sysId) ? `${r.note} (created where the instance lacks it)` : r.note,
      ]),
    ),
    ...returnedSection(plan),
  ];
}

function returnedSection({ changes }: InstallPlan): string[] {
  if (changes === null || changes.returned.length === 0) return [];
  return [
    "",
    "**ServiceNow's records this version no longer changes**:",
    "",
    ...table(
      ["Table", "Record", "What happens"],
      changes.returned.map((r) => [
        r.table,
        r.name,
        r.restored ? "back to ServiceNow's newest version" : "left as it is",
      ]),
    ),
  ];
}

// Our records the version no longer has, by name: what the install deletes, and nothing else.
export function deletionsSection({ changes }: InstallPlan): string[] {
  if (changes === null || changes.deletions.length === 0) return [];
  return [
    "",
    "**Our records it deletes**: this version no longer has them, and nobody changed them on the instance since we installed them.",
    "",
    ...table(
      ["What", "Name", "Table"],
      changes.deletions.map((d) => [wordsOf(d).one, d.name, d.table]),
    ),
  ];
}

// The store applications the plan installs and updates, in the summary's words.
export function storeChanges(plan: InstallPlan): string {
  const changes = [
    [plan.components.filter((c) => c.action === "install").length, "installed"],
    [plan.updates?.length ?? 0, "updated"],
  ] as const;
  const said = changes
    .filter(([n]) => n > 0)
    .map(([n, verb], i) => (i === 0 ? `${n} store application(s) ${verb}` : `${n} ${verb}`));
  return said.length === 0 ? "" : ` and ${said.join(" and ")}`;
}

// What the components section says about store applications: that installing one cannot be
// undone, the demo data some bring (ADR-0048), and the demo modules left out without --demo.
export function componentNotes(plan: InstallPlan): string[] {
  return [
    ...(plan.components.some((c) => c.action === "install")
      ? [
          "Installing a store application cannot be undone by the install: it also installs the dependencies the store names, and removing it is done in Application Manager, where it may take data with it.",
          "",
        ]
      : []),
    ...(plan.components.some((c) => c.demoData === true)
      ? [
          "**Demo data** (`--demo`, ADR-0048): the applications marked *install with its demo data* load the platform's own demo records. Demo data a store application loads cannot be removed by snagentic.",
          "",
        ]
      : []),
    ...(plan.demoOnly.length === 0
      ? []
      : [
          `**Demo modules left out** (installed only with \`--demo\`): ${plan.demoOnly.join(", ")}`,
          "",
        ]),
  ];
}

// The demo modules' properties --demo turns on, never promoted (ADR-0049).
export function demoSettingsNote(plan: InstallPlan): string[] {
  const settings = Object.entries(plan.demoSettings);
  if (settings.length === 0) return [];
  const named = settings.map(([name, value]) => `\`${name}\` = \`${value}\``).join(", ");
  return [
    `**Demo modules turned on.** After the modules, the install sets ${named}, so their loaders run. The change goes into an update set of its own, \`snagentic: demo settings (development only)\`, set to *ignore*: it is never promoted, and the modules' own update sets keep them off (ADR-0049).`,
    "",
  ];
}

// The selection the plan was asked for, in words and as the flags that ask it again.
export function selectionText(plan: InstallPlan): string {
  const { processes, modules } = plan.selection;
  const parts = [
    ...(processes === undefined
      ? []
      : [`processes ${processes.map((p) => `\`${p}\``).join(", ")}`]),
    ...(modules === undefined ? [] : [`modules ${modules.map((m) => `\`${m}\``).join(", ")}`]),
  ];
  return parts.length === 0 ? "every module" : parts.join(" and ");
}

// The flag that names the plan's data source; none when the selection has no data.
const DATA_FLAGS = { demo: "--demo ", directory: "--data <directory> ", none: "" } as const;

export function selectionFlags(plan: InstallPlan): string {
  const { processes, modules } = plan.selection;
  return [
    ...(processes === undefined ? [] : [`--processes ${processes.join(" ")} `]),
    ...(modules === undefined ? [] : modules.map((m) => `--modules ${m} `)),
    ...(DATA_FLAGS[plan.data.source] === "" ? [] : [DATA_FLAGS[plan.data.source]]),
    ...(plan.data.domain.separated ? [`--domain ${plan.data.domain.name} `] : []),
    ...(plan.licences === undefined ? [] : [`--licences ${plan.licences.join(" ")} `]),
    ...(plan.keepApps === true ? ["--keep-apps "] : []),
  ].join("");
}

// Files an earlier version wrote that this one dropped (ADR-0095).
export function droppedSection({ dropped }: InstallPlan): string[] {
  const list = (title: string, paths: readonly string[]) =>
    paths.length === 0
      ? []
      : [
          "",
          title,
          "",
          ...table(
            ["File"],
            paths.map((path) => [`\`${path}\``]),
          ),
        ];
  return [
    ...list(
      "**Files this version no longer has**: the install takes them out of the workspace.",
      dropped.removed.map((file) => file.path),
    ),
    ...list(
      "**Files that stay for now**: this version no longer has them, and they go when a plan holds every installed module they came with.",
      dropped.waiting,
    ),
  ];
}

// Each requirement on another pack's module, and the install report that shows it met (ADR-0068).
export function requirementsSection(plan: InstallPlan): string[] {
  const met = plan.requirements ?? [];
  if (met.length === 0) return [];
  return [
    "",
    "**Modules of other packs they require** (ADR-0068): installed on the instance by another pack's install, never by this one.",
    "",
    ...table(
      ["Module", "Requires", "Why", "Installed by"],
      met.map((r) => [r.module, `${r.pack} ${r.requires}`, r.why, r.report]),
    ),
  ];
}
