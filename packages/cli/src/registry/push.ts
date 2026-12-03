import { actingAs, InstanceName, pushUnits } from "@snagentic/core";
import { z } from "zod";
import { connectForWrite } from "./connect";
import { NextCalls } from "./knowledge-schemas";
import { AbandonedUnits, abandon, abandonedText } from "./push-abandon";
import { installerOf, unitPlanDependencies } from "./unit-delivery";
import { defineUseCase } from "./use-case";

// What the batch is linked to on the git platform (ADR-0022).
function pullRequestLine(pr: {
  readonly status: string;
  readonly url?: string | undefined;
  readonly reason?: string | undefined;
}): string {
  switch (pr.status) {
    case "created":
      return `draft pull request opened: ${pr.url ?? ""}`;
    case "none":
      return "no pull request for this branch yet: push with --draft-pr to open one";
    case "unavailable":
      return `no pull request linked: ${pr.reason ?? ""}`;
    default:
      return `pull request: ${pr.url ?? ""}`;
  }
}

export const push = defineUseCase({
  help: {
    summary: "Deliver an approved plan to development",
    section: "Develop",
    order: 5,
    details:
      "Recheck the workspace and instance against the plan from snagentic plan-push, then " +
      "deliver the approved changes to development update sets. Stops if the plan no longer " +
      "matches. Pass --confirm only after the user approved the plan. Reuse any planning " +
      "overrides. With --abandon-pending it delivers nothing: it drops an unfinished delivery " +
      "that recovery refuses, lists what stays on the instance, and rolls nothing back.",
    effects:
      "Writes to the development instance and commits delivery ledgers locally; --draft-pr " +
      "may also create a pull request. --abandon-pending sends the instance nothing: it commits " +
      "a record of what stays there and clears the push journal.",
    examples: [
      ["push", "--instance", "dev", "--plan", "PLAN_ID", "--confirm"],
      ["push", "--instance", "dev", "--abandon-pending", "--plan", "UNFINISHED_PUSH_ID"],
    ],
    options: {
      plan: "Plan ID returned by snagentic plan-push; with --abandon-pending, the unfinished push shown by snagentic status",
      confirm: "Confirm that the user approved the plan, or what an abandoned delivery leaves",
      label: "Update-set label; reuse the value used for planning (default: git branch)",
      allowCollisions: "Accept ownership collisions; also use this override when planning",
    },
  },
  name: "push",
  description:
    "Deliver a reviewed plan to the development instance: loads the planned units of the " +
    "Fluent source (fluent/load) into " +
    "the branch's update set batch, 'snagentic: <label>' (global changes) with a child " +
    "'snagentic: <label> [<scope>]' per other scope, checks each was captured and reads it " +
    "back, then commits the ledgers. Pass pr " +
    "to name the branch's pull request; otherwise its open one is linked when the GitHub CLI " +
    "is signed in. draftPr opens a draft pull request first when there is none (the planned " +
    "changes must be committed). Only with the planId from plan_push and confirm=true, after the user approved " +
    "the plan. Refuses if anything changed since the plan, on the instance or in the workspace. " +
    "abandonPending=true delivers nothing: for an unfinished delivery that recoverPending refuses, " +
    "it lists what the stopped push left on the instance and in which update set (without confirm, " +
    "as the refusal to show the user), then with confirm=true records that list in a commit and " +
    "clears the pending journal so the workspace can plan again. It sends the instance nothing and " +
    "rolls nothing back; plan is then the unfinished push's id, from status.",
  input: z.object({
    instance: z.string().describe("the development instance"),
    plan: z.string().describe("the planId from plan_push"),
    confirm: z.boolean().default(false).describe("true once the user approved the plan"),
    label: z.string().optional().describe("names the update sets (default: the git branch)"),
    pr: z
      .string()
      .regex(/^https?:\/\/\S+$/, "a pull request URL")
      .optional()
      .describe("the branch's pull request (default: found with the GitHub CLI)"),
    draftPr: z
      .boolean()
      .default(false)
      .describe("open a draft pull request when the branch has none (needs committed changes)"),
    allowCollisions: z.boolean().default(false),
    recoverPending: z
      .boolean()
      .default(false)
      .describe(
        "confirm a receipt-only recovery plan; rechecks original captures and live content without loading metadata",
      ),
    abandonPending: z
      .boolean()
      .default(false)
      .describe(
        "drop the unfinished delivery named by plan instead of delivering: lists what stays on the instance, rolls nothing back, sends the instance nothing",
      ),
  }),
  output: z.object({
    instance: z.string(),
    planId: z.string(),
    pullRequest: z.object({
      status: z.enum(["given", "found", "created", "none", "unavailable"]),
      url: z.string().optional(),
      reason: z.string().optional(),
    }),
    batch: z.object({
      name: z.string(),
      sysId: z.string(),
      created: z.boolean(),
      link: z.string(),
    }),
    updateSets: z
      .array(
        z.object({
          scope: z.string(),
          name: z.string(),
          sysId: z.string(),
          created: z.boolean(),
          link: z.string(),
        }),
      )
      .readonly(),
    units: z
      .array(
        z.object({
          project: z.string(),
          updateName: z.string(),
          table: z.string(),
          name: z.string(),
          operation: z.enum(["create", "load", "delete", "record", "forget", "restore"]),
          captured: z.boolean().describe("recorded in the update set under its update name"),
          applied: z.boolean().describe("read back, the instance holds what the build loaded"),
          refused: z
            .string()
            .nullable()
            .describe("why the platform skipped it during the load, from its system log"),
          mismatches: z
            .array(z.string())
            .readonly()
            .describe("not applied: each field or row the instance holds otherwise than the build"),
        }),
      )
      .readonly(),
    notCaptured: z.number(),
    notApplied: z.number(),
    refused: z
      .array(
        z.object({
          table: z.string(),
          reason: z.string(),
          records: z.array(z.string()).readonly(),
          action: z.string().describe("what unblocks these records"),
        }),
      )
      .readonly()
      .describe("records the platform skipped, by table and reason"),
    ledgerCommit: z
      .string()
      .nullable()
      .describe("the commit of the ledgers: what each unit now agrees with on the instance"),
    warnings: z
      .array(z.string())
      .readonly()
      .describe(
        "what the push could not finish after reaching the instance, with the command to do it",
      ),
    abandoned: AbandonedUnits,
    next: NextCalls,
  }),
  flags: { readOnly: false, destructive: true, requiresDevelopmentInstance: true },
  mcp: true,
  mcpProfiles: ["develop"],
  async handle(input, context, run) {
    if (input.abandonPending) return abandon(input, context);
    const connection = await connectForWrite(context, input.instance, run.signal);
    const { root, profile, reader } = connection;
    run.progress({ message: `pushing plan ${input.plan} as ${actingAs(profile)}` });
    const instance = InstanceName.parse(input.instance);
    return pushUnits(
      {
        ...unitPlanDependencies(context, connection, run.signal, run.recheckUnits),
        decodeCapture: context.decodeCapture,
        workspace: context.delivery(root, instance),
        reader,
        writer: reader.writer,
        journal: context.pushJournal(root, instance),
        username: profile.auth.username,
        url: profile.url,
        pullRequests: context.pullRequests(root),
        installer: installerOf(connection),
      },
      {
        instance: connection.name,
        planId: input.plan,
        confirm: input.confirm,
        allowCollisions: input.allowCollisions,
        ...(input.label === undefined ? {} : { label: input.label }),
        ...(input.pr === undefined ? {} : { pr: input.pr }),
        draftPr: input.draftPr,
        ...(input.recoverPending ? { recoverPending: true } : {}),
      },
    );
  },
  render(output) {
    if (output.abandoned !== undefined) return abandonedText(output);
    return [
      `batch ${output.batch.created ? "created" : "reused"}: ${output.batch.name}  ${output.batch.link}`,
      pullRequestLine(output.pullRequest),
      ...output.updateSets
        .filter((set) => set.sysId !== output.batch.sysId)
        .map((set) => `update set ${set.created ? "created" : "reused"}: ${set.name}  ${set.link}`),
      ...output.units.flatMap((u) => [
        `${u.operation.padEnd(6)} ${u.updateName}${u.captured ? "" : "  NOT captured in the update set"}${u.applied ? "" : "  NOT applied as built"}${u.refused === null ? "" : ` (refused: ${u.refused})`}`,
        ...u.mismatches.map((m) => `         ${m}`),
      ]),
      ...output.refused.map(
        (g) => `refused: ${g.records.length} ${g.table} record(s), ${g.reason}: ${g.action}`,
      ),
      output.ledgerCommit !== null
        ? `ledger committed: ${output.ledgerCommit.slice(0, 10)}`
        : output.warnings.length > 0
          ? "ledger not committed"
          : "no ledger change",
      ...output.warnings.map((w) => `warning: ${w}`),
      output.notCaptured + output.notApplied === 0
        ? `pushed ${output.units.length} unit(s)`
        : `${output.notCaptured} load(s) not captured, ${output.notApplied} not applied as built: check them on the instance before moving the update set; to change what was sent, correct the source and plan again: the plan replaces a write the instance kept unchanged`,
    ].join("\n");
  },
  exitCode: (output) => (output.notCaptured + output.notApplied === 0 ? 0 : 1),
});
