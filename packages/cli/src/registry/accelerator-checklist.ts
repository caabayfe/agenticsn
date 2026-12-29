import {
  getInstance,
  InstanceName,
  installSettings,
  readSettings,
  type SetupChecklist,
  setupChecklist,
  VERSION,
} from "@snagentic/core";
import { z } from "zod";
import { SheetBlocks } from "./accelerator-describe";
import { connect } from "./connect";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { workspaceRoot } from "./workspace-root";

const step = {
  id: z.string().describe("what settings save --done names it by"),
  done: z.boolean().describe("a person said it is done, on this computer"),
};

const ChecklistOutput = z.object({
  pack: z.string(),
  version: z.string(),
  instance: z.string(),
  modules: z
    .array(z.object({ id: z.string(), label: z.string() }))
    .readonly()
    .describe("the modules the install reports committed in this workspace show"),
  settings: z
    .array(
      z.object({
        property: z.string(),
        module: z.string(),
        note: z.string(),
        fact: z
          .enum(["held", "unset", "missing", "unread"])
          .describe("held: a value of its own; unset: empty, or as ServiceNow ships it"),
      }),
    )
    .readonly(),
  unread: z
    .object({ code: z.string(), message: z.string(), hint: z.string() })
    .nullable()
    .describe("why the instance's settings could not be read"),
  components: z
    .array(
      z.object({
        kind: z.enum(["plugin", "app"]),
        id: z.string(),
        active: z.boolean(),
        modules: z.array(z.string()).readonly(),
      }),
    )
    .readonly()
    .nullable()
    .describe("as the instance was last pulled; null before its first pull"),
  jobs: z
    .array(
      z.object({
        ...step,
        job: z.string(),
        note: z.string(),
        modules: z.array(z.string()).readonly(),
      }),
    )
    .readonly()
    .describe("jobs a platform admin runs once"),
  steps: z
    .array(z.object({ ...step, module: z.string(), blocks: SheetBlocks }))
    .readonly()
    .describe("what each module's sheet leaves to the client"),
  tries: z.array(z.string()).readonly().describe("the modules whose sheet says how to try them"),
});

type Output = z.output<typeof ChecklistOutput>;

const mark = (done: boolean) => (done ? "[x]" : "[ ]");

const FACTS = {
  unset: "is empty, or as ServiceNow ships it",
  missing: "does not exist on the instance",
  unread: "was not read",
} as const;

function personLines(output: Output): string[] {
  return [
    ...output.settings.flatMap((s) =>
      s.fact === "held" ? [] : [`[ ] setting ${s.property} ${FACTS[s.fact]}: ${s.note}`],
    ),
    ...(output.components ?? [])
      .filter((c) => !c.active)
      .map((c) => `[ ] ${c.kind} ${c.id} is not as ${c.modules.join(", ")} needs it`),
    ...output.jobs.map((j) => `${mark(j.done)} run the job ${j.job} once: ${j.note}`),
    ...output.steps.map(
      (s) =>
        `${mark(s.done)} client steps of ${s.module}: snagentic accelerator describe ${output.pack} ${s.module}`,
    ),
  ];
}

function render(output: Output): string {
  const held = output.settings.filter((s) => s.fact === "held").length;
  const active = (output.components ?? []).filter((c) => c.active).length;
  const left = personLines(output);
  return [
    `${output.pack} ${output.version} on ${output.instance}: ${output.modules.length} modules installed`,
    ...(output.unread === null
      ? []
      : [`the instance was not read: ${output.unread.message}`, `  ${output.unread.hint}`]),
    "for you to do:",
    ...(left.length === 0 ? ["  nothing"] : left.map((line) => `  ${line}`)),
    "checked:",
    `  ${held} of ${output.settings.length} settings hold a value`,
    output.components === null
      ? "  the instance was not pulled yet, so its plugins are not known"
      : `  ${active} of ${output.components.length} plugins and applications are active, as last pulled`,
    ...(output.tries.length === 0 ? [] : [`to try: ${output.tries.join(", ")}`]),
  ].join("\n");
}

const said = ({ pack, ...checklist }: SetupChecklist, instance: string): Output => ({
  ...checklist,
  pack: pack.id,
  version: pack.version,
  instance,
});

export const acceleratorChecklist = defineUseCase({
  help: {
    summary: "List what is left to do after an install",
    section: "Additional workflows",
    group: HELP_GROUPS.accelerator,
    details:
      "For the modules an instance has, check the settings they need and the plugins they use, " +
      "and list what they leave to a person: jobs to run once and the client steps of each " +
      "module's sheet. Mark a step done with settings save --done.",
    effects:
      "Reads the pack, the mirrored inventory, the committed install reports and, on the " +
      "instance, the settings the modules name; changes nothing.",
    examples: [["accelerator", "checklist", "itsm", "dev"]],
  },
  group: "accelerator",
  name: "checklist",
  description:
    "What is left to do on an instance after its modules were installed (ADR-0081): the settings " +
    "they need, read on the instance; their plugins and store applications, as last pulled; the " +
    "jobs to run once and the client steps of their sheets, with the ones a person marked done; " +
    "and the modules whose sheet says how to try them.",
  input: z.object({ pack: z.string(), instance: z.string() }),
  output: ChecklistOutput,
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  arguments: ["pack", "instance"],
  async handle(input, context, run) {
    const root = await workspaceRoot(context);
    const name = InstanceName.parse(input.instance);
    const { url } = await getInstance(root, name, context.profiles);
    const saved = await readSettings(context.settings.store);
    const checklist = await setupChecklist(
      {
        packs: context.packs,
        inventory: context.inventory,
        workspace: context.packWorkspace(root, name),
        sheets: context.sheets,
        settings: async () =>
          installSettings((await connect(context, input.instance, run.signal)).reader),
      },
      {
        pack: input.pack,
        instance: { root, name: String(name) },
        snagentic: VERSION,
        done: saved.done[url]?.[input.pack] ?? [],
        signal: run.signal,
      },
    );
    return said(checklist, String(name));
  },
  render,
  exitCode: () => 0,
});
