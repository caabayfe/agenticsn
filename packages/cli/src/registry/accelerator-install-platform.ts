import {
  getInstance,
  InstanceName,
  installPlatform,
  type PlatformResult,
  storeOffers,
  VERSION,
} from "@snagentic/core";
import { z } from "zod";
import { renderPlatform } from "./accelerator-install-platform-render";
import { SelectionInput, selectionOf } from "./accelerator-schemas";
import { connect } from "./connect";
import { callerFor, installSteps } from "./install-steps";
import { openInstaller, platformInstaller } from "./platform-installer";
import { pull } from "./pull";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";

const Step = z.object({
  step: z.string(),
  outcome: z.enum(["done", "skipped", "stopped"]),
  detail: z.string(),
  seconds: z.number(),
  progressId: z.string().optional(),
});

export const PlatformOutput = z.object({
  pack: z.string(),
  version: z.string(),
  instance: z.string(),
  kind: z.string(),
  mode: z.enum(["components-only", "platform"]),
  from: z.object({ instance: z.string(), planId: z.string() }),
  planId: z.string(),
  planPath: z.string(),
  reportPath: z.string().nullable(),
  components: z
    .array(z.object({ id: z.string(), action: z.string(), version: z.string().nullable() }))
    .readonly(),
  actions: z.array(z.object({ step: z.string(), disposition: z.string() })).readonly(),
  problems: z.array(z.string()).readonly(),
  warnings: z.array(z.string()).readonly(),
  steps: z.array(Step).readonly(),
  stopped: Step.nullable(),
  drift: z.array(z.string()).readonly(),
  commit: z.string().nullable(),
});

// What the admin reads: the plan, and after a run its steps and the drift found.
function outputOf(result: PlatformResult): z.output<typeof PlatformOutput> {
  const { plan } = result;
  return {
    pack: plan.pack,
    version: plan.version,
    instance: plan.instance.name,
    kind: plan.instance.kind,
    mode: plan.mode,
    from: { instance: plan.from.instance, planId: plan.from.planId },
    planId: plan.planId,
    planPath: result.planPath,
    reportPath: result.reportPath,
    components: plan.components.map((c) => ({
      id: `${c.kind} ${c.id}`,
      action: c.action,
      version: c.development,
    })),
    actions: plan.actions.map((a) => ({
      step: `${a.module}: ${a.action.type}`,
      disposition: a.disposition,
    })),
    problems: plan.problems,
    warnings: plan.warnings,
    steps: result.steps,
    stopped: result.stopped,
    drift: result.drift,
    commit: result.commit,
  };
}

export const acceleratorInstallPlatform = defineUseCase({
  help: {
    summary: "Install a pack's components and platform actions on test or production",
    section: "Additional workflows",
    group: HELP_GROUPS.accelerator,
    details:
      "The one write snagentic makes to a test or production instance. It repeats a completed " +
      "development install (--from): the platform components at development's versions and, " +
      "unless --components-only, the platform actions development did. Nothing else: no " +
      "metadata, records, data or update sets. Without --confirm it writes the plan; with " +
      "--confirm PLAN_ID it runs it with the installer account's credential, supplied for this " +
      "run and never stored, then checks the result against development and reports drift.",
    effects:
      "Writes a local plan; confirmed execution installs components and performs platform " +
      "actions on the test or production instance, and commits a report.",
    examples: [["accelerator", "install-platform", "itsm", "uat", "--from", "dev"]],
  },
  group: "accelerator",
  name: "install-platform",
  description:
    "Install a pack's platform components and, unless --components-only, its modules' platform " +
    "actions on a test or production instance, at parity with a completed development install " +
    "(ADR-0038 section 5, ADR-0066 decision 6). CLI only; needs the installer credential.",
  input: z.object({
    pack: z.string(),
    instance: z.string(),
    from: z.string().describe("the development instance whose completed install this one repeats"),
    ...SelectionInput,
    componentsOnly: z
      .boolean()
      .default(false)
      .describe("install the components only, and perform no platform action"),
    installer: z
      .string()
      .optional()
      .describe(
        "the installer account (admin); its password is asked for, or read from SNAGENTIC_<NAME>_INSTALLER_PASSWORD",
      ),
    confirm: z.string().optional().describe("the plan id the admin approved"),
  }),
  output: PlatformOutput,
  flags: {
    readOnly: false,
    destructive: true,
    requiresDevelopmentInstance: false,
    installsOnTestAndProduction: true,
  },
  mcp: false,
  arguments: ["pack", "instance"],
  async handle(input, context, run) {
    // Plans and checks read with the instance's read-only credential (ADR-0012, layer 4).
    const { root, name, profile, pager } = await connect(context, input.instance, run.signal);
    const from = await getInstance(root, InstanceName.parse(input.from), context.profiles);
    const opened =
      input.confirm === undefined
        ? null
        : await openInstaller(context, profile, input.installer, run.signal);
    const call = callerFor(context, run);
    const steps = installSteps(context, { root, instance: name, pack: input.pack }, call);
    const workspace = context.packWorkspace(root, name);
    const result = await installPlatform(
      {
        packs: context.packs,
        inventory: context.inventory,
        workspace,
        catalog: { available: (scopes, signal) => storeOffers(pager, scopes, signal) },
        parity: context.parityRecords(root),
        journal: context.installJournal(root, name),
        now: context.clock,
        files: { writeFile: steps.writeFile, commit: steps.commit },
        refresh: async () => {
          await call(pull, { instance: input.instance });
        },
        reports: (pack) => workspace.installReports(pack),
        ...(opened === null ? {} : { installer: platformInstaller(context, String(name), opened) }),
      },
      {
        ...selectionOf(input),
        pack: input.pack,
        instance: { root, name: String(name), kind: profile.kind },
        from: input.from,
        fromKind: from.kind,
        mode: input.componentsOnly ? "components-only" : "platform",
        snagentic: VERSION,
        signal: run.signal,
        ...(input.confirm === undefined ? {} : { confirm: input.confirm }),
      },
    );
    return outputOf(result);
  },
  render: renderPlatform,
  exitCode: (output) =>
    output.problems.length > 0 || output.stopped !== null || output.drift.length > 0 ? 1 : 0,
});
