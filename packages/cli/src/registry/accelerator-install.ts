import {
  type AuthoringWorkspace,
  applyDevelopmentSettings,
  changedRecords,
  completeUpdateSets,
  DEMO_SETTINGS_SET,
  DEVELOPMENT_SETTINGS_SET,
  type FormFieldFact,
  findExisting,
  INSTALL_LIMITS,
  InstanceName,
  installedStoreApps,
  installPatiently,
  installSettings,
  installSettingWriter,
  type ListFact,
  mirrorSchema,
  openUpdateSets,
  PACES,
  paceFor,
  readLayouts,
  readSections,
  stopAdvice,
  storeOffers,
  type TransformTarget,
  VERSION,
} from "@snagentic/core";
import { z } from "zod";
import { installProgress } from "./accelerator-install-progress";
import { renderPlan, renderRun } from "./accelerator-install-render";
import { answering, heldAwake, installTime } from "./accelerator-install-unattended";
import { InstallViewOutput, installView } from "./accelerator-install-view";
import {
  DataSourceInput,
  installSourceOf,
  SelectionInput,
  selectionOf,
} from "./accelerator-schemas";
import { connectForWrite } from "./connect";
import { callerFor, installSteps } from "./install-steps";
import { knowledgeSession } from "./knowledge-session";
import { affectedCounter, platformActions } from "./platform-actions";
import { defineUseCase, type UseCaseContext } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";

const Step = z.object({
  step: z.string(),
  outcome: z.enum(["done", "skipped", "stopped"]),
  detail: z.string(),
  seconds: z.number(),
  // The instance's progress for a component change whose outcome the run lost.
  progressId: z.string().optional(),
  code: z.string().optional().describe("the code of the error that stopped it"),
});

// The install steps that read or write the instance directly, through the open connection.
type Connection = Awaited<ReturnType<typeof connectForWrite>>;

function connectedSteps(connection: Connection, workspace: AuthoringWorkspace) {
  const { reader, profile } = connection;
  return {
    completeUpdateSets: (sets: readonly { readonly sysId: string }[], signal: AbortSignal) =>
      completeUpdateSets(
        reader.writer,
        sets.map((s) => s.sysId),
        signal,
      ),
    developmentSettings: (
      values: Readonly<Record<string, string>>,
      signal: AbortSignal,
      purpose: "tests" | "demo",
    ) =>
      applyDevelopmentSettings(
        { reader, writer: reader.writer, signal },
        profile.auth.username,
        values,
        purpose === "demo" ? DEMO_SETTINGS_SET : DEVELOPMENT_SETTINGS_SET,
      ),
    writeSetting: installSettingWriter({ reader, writer: reader.writer }, profile.auth.username),
    changedThere: (records: readonly TransformTarget[], signal: AbortSignal) =>
      changedRecords({ reader, workspace, signal }, String(profile.name), records),
    // Plugin activations and store installs share the CI/CD progress resource.
    progress: (progressId: string, signal: AbortSignal) =>
      reader.plugins.progress(progressId, signal),
    layouts: (facts: readonly ListFact[], signal: AbortSignal) =>
      readLayouts(reader, facts, signal),
    sections: (facts: readonly FormFieldFact[], signal: AbortSignal) =>
      readSections(reader, facts, signal),
  };
}

// What the plan reads live on the instance: update sets in progress (ADR-0018), the store's
// offer for the pack's applications (spec 011, I3), the settings the modules name (ADR-0064) and
// the records the client's rows name (ADR-0087).
function liveFacts(connection: Connection, now: () => Date) {
  const { reader, pager } = connection;
  return {
    updateSets: {
      open: (signal: AbortSignal) => openUpdateSets({ pager, statistics: reader, now }, signal),
    },
    catalog: {
      available: (scopes: readonly string[], signal: AbortSignal) =>
        storeOffers(pager, scopes, signal),
      installed: (signal: AbortSignal) => installedStoreApps(pager, signal),
    },
    settings: installSettings(reader),
    affected: affectedCounter(pager),
    existing: {
      find: (table: string, field: string, values: readonly string[], signal: AbortSignal) =>
        findExisting(pager, table, field, values, signal),
    },
  };
}

const Input = z.object({
  pack: z.string(),
  instance: z.string(),
  ...SelectionInput,
  ...DataSourceInput,
  licences: z
    .array(z.string())
    .optional()
    .describe("the client's licences: install only the modules they cover (ADR-0059)"),
  sync: z
    .boolean()
    .default(false)
    .describe("pull and integrate before planning, so the plan reads the instance as it is now"),
  allow: z
    .array(z.enum(INSTALL_LIMITS))
    .optional()
    .describe(
      "run the plan without a second approval when it does no more than this: plugins turns on " +
        "those the modules need (they cannot be turned off again), store-apps installs or " +
        "updates the applications they need, app-updates brings every other one to its latest " +
        "version, settings sets those nobody changed (ADR-0082)",
    ),
  keepApps: z
    .boolean()
    .default(false)
    .describe(
      "leave the store applications at the versions they have, except those a module needs newer " +
        "(ADR-0088)",
    ),
  confirm: z.string().optional().describe("the plan id the admin approved"),
  pace: z
    .enum(PACES)
    .optional()
    .describe(
      "gentle rests between modules and waits for an instance that stops answering; steady " +
        "goes straight on (default: gentle on a developer instance, ADR-0079)",
    ),
});

// What the install is asked, on the workspace's instance.
function queryOf(
  input: z.output<typeof Input>,
  { root, profile }: Connection,
  context: UseCaseContext,
  signal: AbortSignal,
) {
  return {
    ...selectionOf(input),
    pack: input.pack,
    instance: { root, name: String(profile.name), kind: profile.kind },
    source: installSourceOf(input, context.host.cwd),
    snagentic: VERSION,
    signal,
    ...(input.domain === undefined ? {} : { domain: input.domain }),
    ...(input.licences === undefined ? {} : { licences: input.licences }),
    ...(input.sync ? { sync: true } : {}),
    keepApps: input.keepApps,
    ...(input.confirm === undefined ? {} : { confirm: input.confirm }),
    ...(input.allow === undefined
      ? {}
      : { limits: { allow: input.allow, by: profile.auth.username } }),
  };
}

export const acceleratorInstall = defineUseCase({
  help: {
    summary: "Plan and install a pack on development",
    section: "Additional workflows",
    group: HELP_GROUPS.accelerator,
    details:
      "Without --confirm, create a local installation plan for review; with --sync, pull and " +
      "integrate first, so it is planned from the instance as it is now. With --confirm " +
      "PLAN_ID, execute that exact plan: every store application to its latest version (unless " +
      "--keep-apps), prerequisites, validated module delivery and data " +
      "loads. With --allow, plan and run in one go when the plan does no more than what is named; " +
      "otherwise change nothing and say what needs approval. Rerun the same command to resume a " +
      "stopped installation. --data or --demo names " +
      "the data; a selection whose modules load no data needs neither.",
    effects:
      "Writes a local plan; confirmed execution changes the development instance and commits " +
      "an installation report.",
    examples: [["accelerator", "install", "itsm", "dev"]],
  },
  group: "accelerator",
  name: "install",
  description:
    "Install an accelerator pack's modules on a development instance (ADR-0038). Without " +
    "--confirm it writes the install plan for the platform admin (store applications to update, " +
    "components to activate, " +
    "each module's update set and source, out-of-box records changed, data to load, risks) " +
    "and changes nothing. With --confirm <plan id> it runs exactly that plan: components, then " +
    "each module through validate, plan_push and push into its own update set, then the data, " +
    "then commits the plan and a report. A run that stops resumes with the same command.",
  input: Input,
  output: z.object({
    planId: z.string(),
    planPath: z.string(),
    reportPath: z.string().nullable(),
    problems: z.array(z.string()).readonly(),
    warnings: z.array(z.string()).readonly(),
    modules: z.array(z.string()).readonly(),
    steps: z.array(Step).readonly(),
    stopped: Step.nullable(),
    commit: z.string().nullable(),
    outside: z
      .array(z.string())
      .readonly()
      .describe("what the plan does that --allow did not: it waits for its id to be confirmed"),
    setAside: z
      .array(z.object({ id: z.string(), reason: z.string() }))
      .readonly()
      .describe(
        "modules an install run with --allow left for the person, as someone changed a record they change",
      ),
    ...InstallViewOutput,
  }),
  flags: { readOnly: false, destructive: true, requiresDevelopmentInstance: true },
  mcp: false,
  arguments: ["pack", "instance"],
  async handle(input, context, run) {
    // Update sets are read live (ADR-0018): the plan lists the pack's earlier ones in progress.
    const connection = await connectForWrite(context, input.instance, run.signal);
    const { root, profile } = connection;
    const name = InstanceName.parse(input.instance);
    // The field check opens the knowledge index; it is closed whatever the install does.
    const schema = mirrorSchema(() => knowledgeSession(context, String(name), run.progress));
    const awake =
      input.confirm === undefined && input.allow === undefined ? null : heldAwake(context, run);
    const time = context.awakeTime();
    try {
      const pace = input.pace ?? paceFor(profile.url);
      const result = await installPatiently(
        {
          packs: context.packs,
          inventory: context.inventory,
          workspace: context.packWorkspace(root, name),
          templates: context.dataTemplates,
          schema,
          ...liveFacts(connection, context.clock),
          steps: {
            ...installSteps(
              context,
              { root, instance: name, pack: input.pack },
              callerFor(context, run),
            ),
            ...connectedSteps(connection, context.authoring(root).workspace),
          },
          journal: context.installJournal(root, name),
          actions: platformActions(connection, { clock: context.clock, sleep: context.sleep }),
          now: context.clock,
          elapsed: time.elapsed,
          progress: (event, far) => run.progress(installProgress(event, far)),
        },
        queryOf(input, connection, context, run.signal),
        { pace, sleep: context.sleep, answers: answering(connection) },
      );
      return {
        planId: result.plan.planId,
        planPath: result.planPath,
        reportPath: result.reportPath,
        problems: result.plan.problems,
        warnings: result.plan.warnings.map((w) => w.text),
        modules: result.plan.modules.map((m) => m.id),
        steps: result.steps,
        stopped: result.stopped,
        commit: result.commit,
        outside: result.outside,
        setAside: result.setAside,
        ...installView(result.plan),
        pace,
        time: await installTime(context.packWorkspace(root, name), result.plan),
        stop: result.stopped === null ? null : stopAdvice(result.stopped),
      };
    } finally {
      awake?.release();
      time.stop();
      await schema.close();
    }
  },
  render(output) {
    return output.reportPath === null ? renderPlan(output) : renderRun(output);
  },
  exitCode: ({ problems, outside, stopped }) =>
    problems.length > 0 || outside.length > 0 || stopped !== null ? 1 : 0,
});
