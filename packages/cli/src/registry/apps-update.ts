import {
  type AppUpdate,
  installedStoreApps,
  isMajor,
  ownInstallsWarnings,
  StoreAppUpdatesChangedError,
  updateStoreApps,
  updatesOf,
  updatesPlanId,
} from "@snagentic/core";
import { z } from "zod";
import { connectForWrite } from "./connect";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";

// What ServiceNow calls the batch, for the person who looks for it, or undoes it, there.
const BATCH_NAME = "snagentic: store application updates";

export const AppUpdatesOutput = z
  .array(
    z.object({
      scope: z.string(),
      name: z.string(),
      from: z.string(),
      to: z.string(),
      major: z.boolean().describe("across a major version: read its release notes first"),
    }),
  )
  .readonly();

export const shownUpdates = (updates: readonly AppUpdate[]) =>
  updates.map((u) => ({
    scope: u.scope,
    name: u.name,
    from: u.from,
    to: u.to,
    major: isMajor(u),
  }));

export const updateLine = (u: z.output<typeof AppUpdatesOutput>[number]) =>
  `${u.major ? "major  " : "       "}${u.scope} ${u.from} to ${u.to}   ${u.name}`;

const Refused = z.object({ scope: z.string(), reason: z.string() });

// Every store application to its latest version, in one batch (ADR-0088). CLI only: the MCP budget
// is full, and accelerator install calls it as one of its steps.
export const appsUpdate = defineUseCase({
  help: {
    summary: "Bring store applications to their latest version",
    section: "Additional workflows",
    group: HELP_GROUPS.apps,
    details:
      "Without --confirm, list the installed store applications with a newer version, major " +
      "versions first, and change nothing. With --confirm PLAN_ID, update exactly those, in one " +
      "ServiceNow batch. --only names the applications to update, to do it in rounds.",
    effects:
      "With --confirm, updates store applications on the development instance; ServiceNow can " +
      "roll the batch back for some days.",
    examples: [
      ["apps", "update", "dev"],
      ["apps", "update", "dev", "--only", "sn_coaching", "sn_ex_sp"],
    ],
  },
  group: "apps",
  name: "update",
  description:
    "List every installed store application the store has a newer version of, on a development " +
    "instance, and with --confirm <plan id> update them all in one ServiceNow batch install, " +
    "without demo data (ADR-0088). An application the instance refuses is named with its reason " +
    "and does not stop the rest. Never retried.",
  input: z.object({
    instance: z.string(),
    only: z
      .array(z.string())
      .optional()
      .describe("update only the applications with these scopes, such as sn_coaching"),
    confirm: z.string().optional().describe("the plan id of the list the admin approved"),
  }),
  output: z.object({
    instance: z.string(),
    planId: z.string(),
    updates: AppUpdatesOutput,
    absent: z
      .array(z.string())
      .readonly()
      .describe("scopes named in --only without a newer version"),
    warnings: z
      .array(z.string())
      .readonly()
      .describe("what these updates start on the instance, to know before approving them"),
    done: z
      .object({
        updated: z.number(),
        refused: z.array(Refused).readonly(),
        progressId: z.string(),
        seconds: z.number(),
      })
      .nullable()
      .describe("what the update did; null when nothing was changed"),
  }),
  flags: { readOnly: false, destructive: true, requiresDevelopmentInstance: true },
  mcp: false,
  arguments: ["instance"],
  async handle(input, context, run) {
    const { name, pager, reader } = await connectForWrite(context, input.instance, run.signal);
    const all = updatesOf(await installedStoreApps(pager, run.signal));
    const { only } = input;
    const updates = only === undefined ? all : all.filter((u) => only.includes(u.scope));
    const absent = (only ?? []).filter((scope) => !updates.some((u) => u.scope === scope));
    const planId = updatesPlanId(name, updates);
    const warnings = ownInstallsWarnings(updates);
    const listed = { instance: name, planId, updates: shownUpdates(updates), absent, warnings };
    if (input.confirm === undefined) return { ...listed, done: null };
    if (input.confirm !== planId) throw new StoreAppUpdatesChangedError(input.confirm, planId);
    if (updates.length === 0) return { ...listed, done: null };
    const deps = { batches: reader.appBatches, sleep: context.sleep, now: context.clock };
    const done = await updateStoreApps(deps, updates, BATCH_NAME, run.signal, (progress) =>
      run.progress({
        message: `updating ${updates.length} store application(s): ${progress.status}`,
        completed: progress.percent,
        total: 100,
      }),
    );
    return { ...listed, done };
  },
  render({ instance, planId, updates, absent, warnings, done }) {
    const missing = absent.length === 0 ? [] : [`no newer version: ${absent.join(", ")}`];
    if (updates.length === 0) {
      return ["every store application is at its latest version", ...missing].join("\n");
    }
    if (done === null) {
      const majors = updates.filter((u) => u.major).length;
      return [
        `${updates.length} store application(s) to update on ${instance}, ${majors} across a major version`,
        ...updates.map((u) => `  ${updateLine(u)}`),
        ...missing,
        ...warnings.map((w) => `warning: ${w}`),
        "nothing was changed; to update them, run the same command with:",
        `  --confirm ${planId}`,
      ].join("\n");
    }
    return [
      `updated ${done.updated} store application(s) on ${instance} in ${done.seconds} s`,
      ...done.refused.map((r) => `  not updated: ${r.scope}: ${r.reason}`),
      `to undo them together, roll back the batch install plan "${BATCH_NAME}" in ServiceNow`,
      `next: snagentic pull ${instance}  (brings in what the updates changed)`,
    ].join("\n");
  },
  exitCode: ({ done }) => ((done?.refused.length ?? 0) > 0 ? 1 : 0),
});
