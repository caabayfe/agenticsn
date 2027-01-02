import {
  FIRST_PAGE_PARTS,
  firstPage,
  type InstallPlan,
  PACES,
  STOP_KINDS,
  settingRows,
  setupJobs,
} from "@snagentic/core";
import { z } from "zod";
import { ExistingOutput } from "./accelerator-install-existing";
import { AppUpdatesOutput, shownUpdates } from "./apps-update";

// The plan's facts the text output shows in sections: the plugins it activates, and the missing
// platform fields grouped by field (several modules can read one).

const Range = z.object({ low: z.number(), high: z.number() });

const PageLine = z.object({
  part: z.enum(FIRST_PAGE_PARTS),
  title: z.string(),
  text: z.string(),
  items: z.array(z.string()).readonly().optional(),
  steps: z
    .array(z.object({ text: z.string(), module: z.string() }))
    .readonly()
    .optional()
    .describe("what a person does, and the module whose sheet says how"),
});

export const InstallViewOutput = {
  page: z
    .object({ title: z.string(), lines: z.array(PageLine).readonly() })
    .describe(
      "the plan's first page: what it adds, changes and deletes, what cannot be undone and what is left to a person (ADR-0095)",
    ),
  rows: z.number().describe("the rows of data the install loads"),
  existing: ExistingOutput,
  pace: z.enum(PACES).describe("the pace it runs at (ADR-0079)"),
  time: z
    .object({ gentle: Range, steady: Range })
    .describe("about how long it takes, in seconds, at each pace"),
  stop: z
    .object({
      kind: z.enum(STOP_KINDS),
      says: z.string(),
      next: z.string(),
      action: z.enum(["sign-in", "read-again"]).nullable(),
    })
    .nullable()
    .describe("what the stop means and what to do about it (ADR-0079); null for a run that ended"),
  pack: z.string(),
  version: z.string(),
  instance: z.string(),
  activates: z
    .array(z.object({ id: z.string(), modules: z.array(z.string()).readonly() }))
    .readonly()
    .describe("the inactive plugins the install activates, and the modules that need them"),
  installs: z
    .array(
      z.object({
        id: z.string(),
        version: z.string(),
        demoData: z.boolean(),
        modules: z.array(z.string()).readonly(),
      }),
    )
    .readonly()
    .describe(
      "the store applications the install installs, at which version, with their demo data",
    ),
  updates: AppUpdatesOutput.describe(
    "the installed store applications brought to their latest version first, major versions first (ADR-0088)",
  ),
  demoOnly: z
    .array(z.string())
    .readonly()
    .describe("demo modules of the selection left out, because the install has no --demo"),
  dataSource: z
    .enum(["demo", "directory", "none"])
    .describe(
      "where the install's data comes from: the pack's demo data (--demo), the client's folder (--data), or none for a selection with no data",
    ),
  skipped: z
    .array(z.object({ id: z.string(), reason: z.string() }))
    .readonly()
    .describe(
      "selected modules left out: a component the install cannot install, or a licence not stated",
    ),
  missingFields: z
    .array(
      z.object({
        field: z.string(),
        from: z.string().nullable(),
        blocking: z.boolean(),
        modules: z
          .array(z.object({ module: z.string(), effect: z.string().nullable() }))
          .readonly(),
      }),
    )
    .readonly()
    .describe("platform fields the instance lacks, with what each module loses without them"),
  notes: z.array(z.string()).readonly().describe("warnings other than missing fields"),
  setup: z
    .array(z.object({ job: z.string(), note: z.string(), modules: z.array(z.string()).readonly() }))
    .readonly()
    .describe(
      "the on-demand scheduled jobs to run once after the install, in order, and the modules that name them (ADR-0062)",
    ),
  settings: z
    .array(
      z.object({
        property: z.string(),
        module: z.string(),
        names: z.string(),
        from: z.string(),
        onInstance: z.string(),
      }),
    )
    .readonly()
    .describe(
      "the ServiceNow settings the install sets after the data, the record each names and what it does with the instance's value (ADR-0064)",
    ),
};

// Several modules can read one field: one entry per field, with each module's loss.
export function missingFields(fields: InstallPlan["fields"]) {
  const groups = new Map<
    string,
    {
      field: string;
      from: string | null;
      blocking: boolean;
      modules: { module: string; effect: string | null }[];
    }
  >();
  for (const f of fields) {
    if (f.state !== "missing" && f.state !== "no-table") continue;
    const field = `${f.table}.${f.field}`;
    const group = groups.get(field) ?? { field, from: f.from, blocking: false, modules: [] };
    group.blocking ||= f.whenMissing === "stop";
    group.modules.push({ module: f.module, effect: f.whenMissing === "warn" ? f.note : null });
    groups.set(field, group);
  }
  return [...groups.values()];
}

// The plugins the install activates, and the modules that need them.
export const activations = (components: InstallPlan["components"]) =>
  components.filter((c) => c.action === "activate").map((c) => ({ id: c.id, modules: c.modules }));

// The store applications the install installs, at the plan's version, with their demo data.
export const installations = (components: InstallPlan["components"]) =>
  components
    .filter((c) => c.action === "install")
    .map((c) => ({
      id: c.id,
      version: c.version ?? "",
      demoData: c.demoData === true,
      modules: c.modules,
    }));

// The warnings other than missing fields, which the output shows in their own section.
export const notesOf = (plan: Pick<InstallPlan, "warnings">): string[] =>
  plan.warnings.filter((w) => w.kind !== "missing-field").map((w) => w.text);

export function installView(plan: InstallPlan) {
  return {
    page: firstPage(plan),
    pack: plan.pack,
    version: plan.version,
    instance: plan.instance.name,
    activates: activations(plan.components),
    installs: installations(plan.components),
    updates: shownUpdates(plan.updates ?? []),
    demoOnly: plan.demoOnly,
    dataSource: plan.data.source,
    rows: plan.data.entities.reduce((n, e) => n + e.rows, 0),
    existing: plan.data.existing ?? [],
    skipped: plan.skipped,
    missingFields: missingFields(plan.fields),
    notes: notesOf(plan),
    setup: setupJobs(plan.modules),
    settings: settingRows(plan),
  };
}
