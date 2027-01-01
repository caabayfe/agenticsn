import { addPack, InstanceName, VERSION } from "@snagentic/core";
import { z } from "zod";
import { SelectionInput, selectionOf, Waiting, waitingLines } from "./accelerator-schemas";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { workspaceRoot } from "./workspace-root";

export const acceleratorAdd = defineUseCase({
  help: {
    summary: "Prepare pack source for manual delivery",
    section: "Additional workflows",
    group: HELP_GROUPS.accelerator,
    details:
      "Add selected modules as Fluent source on an accelerator branch and merge it into the " +
      "current branch. Resolve prerequisites first with snagentic accelerator check. Then " +
      "validate, plan and push through the normal delivery workflow.",
    effects:
      "Writes source, commits an accelerator branch and merges it locally; does not write to the instance.",
    examples: [["accelerator", "add", "itsm", "dev"]],
  },
  group: "accelerator",
  name: "add",
  description:
    "Write an accelerator pack's modules into the workspace (ADR-0026, ADR-0031, ADR-0038): their " +
    "Fluent source into the projects under source/, committed to the branch accelerator/<pack>/" +
    "<instance> and merged into this one, and the out-of-box records they customize, to adopt " +
    "and edit next. Changes nothing on the instance: validate, plan_push and push deliver it. " +
    "Refuses until accelerator check says every module is ready.",
  input: z.object({
    pack: z.string(),
    instance: z.string(),
    ...SelectionInput,
    demo: z
      .boolean()
      .default(false)
      .describe("add the pack's demo modules too; without it they are left out and named"),
  }),
  output: z.object({
    pack: z.string(),
    instance: z.string(),
    version: z.string(),
    selected: z.array(z.string()).readonly(),
    waiting: Waiting,
    demoOnly: z
      .array(z.string())
      .readonly()
      .describe("demo modules the selection holds, left out without --demo"),
    branch: z.string(),
    commit: z.string(),
    copied: z.array(z.string()).readonly().describe("Fluent source files written"),
    adoptions: z
      .array(
        z.object({
          capability: z.string(),
          table: z.string(),
          sysId: z.string(),
          note: z.string(),
        }),
      )
      .readonly()
      .describe("out-of-box records to adopt, then edit as the note says"),
    removed: z.array(z.string()).readonly(),
    conflicts: z.array(z.string()).readonly(),
    repeated: z
      .array(
        z.object({ path: z.string(), property: z.string(), lines: z.array(z.number()).readonly() }),
      )
      .readonly()
      .describe("properties the merge set twice in one object: keep one, then commit"),
  }),
  flags: { readOnly: false, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  arguments: ["pack", "instance"],
  async handle(input, context, run) {
    const root = await workspaceRoot(context);
    const name = InstanceName.parse(input.instance);
    return addPack(
      {
        packs: context.packs,
        inventory: context.inventory,
        workspace: context.packWorkspace(root, name),
      },
      {
        pack: input.pack,
        instance: { root, name },
        snagentic: VERSION,
        demo: input.demo,
        ...selectionOf(input),
        ...(run.droppedFiles === undefined ? {} : { drop: run.droppedFiles }),
      },
    );
  },
  render(output) {
    const added = [
      `added ${output.pack} ${output.version} (${output.selected.join(", ")}): ${output.copied.length} file(s), merged from ${output.branch}`,
      ...output.copied.map((path) => `  ${path}`),
    ];
    const demoOnly =
      output.demoOnly.length === 0
        ? []
        : [
            `demo modules left out (${output.demoOnly.length}): ${output.demoOnly.join(", ")}; add them with --demo`,
          ];
    const removed = output.removed.map(
      (r) => `no longer in the pack, kept: ${r} (an install takes it out)`,
    );
    const adopt = output.adoptions.map(
      (a) =>
        `next (${a.capability}): snagentic adopt --instance ${output.instance} ${a.table}:${a.sysId}, then ${a.note}`,
    );
    const open = [
      ...output.conflicts.map((c) => `conflict: ${c}`),
      ...output.repeated.map((r) => `conflict: ${repeatedLine(r)}`),
    ];
    const last =
      open.length === 0
        ? ["next: snagentic validate, then snagentic plan-push"]
        : [...open, "resolve the conflicts, commit, then snagentic validate"];
    return [
      ...added,
      ...demoOnly,
      ...waitingLines(output.waiting),
      ...removed,
      ...adopt,
      ...last,
    ].join("\n");
  },
  exitCode: (output) => (output.conflicts.length + output.repeated.length === 0 ? 0 : 1),
});

// git merged both sides cleanly, but each added the property: the build would refuse the file.
export function repeatedLine(r: {
  readonly path: string;
  readonly property: string;
  readonly lines: readonly number[];
}): string {
  return `${r.path}: the merge sets ${r.property} twice (lines ${r.lines.join(", ")}); keep one`;
}
