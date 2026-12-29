import { INVALID_PACK_HINT, surveyPacks } from "@snagentic/core";
import { z } from "zod";
import { PackSummary } from "./accelerator-schemas";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";

export const acceleratorList = defineUseCase({
  help: {
    summary: "List packs, processes and modules",
    section: "Additional workflows",
    group: HELP_GROUPS.accelerator,
    details:
      "Discover bundled accelerator packs and packs configured in the workspace. Lists their " +
      "processes and modules. A pack that is not valid is named with what is wrong " +
      "with it, after the others, and the command exits 1.",
    effects: "Reads local pack definitions; does not call the instance.",
    examples: [["accelerator", "list"]],
  },
  group: "accelerator",
  name: "list",
  description:
    "List the accelerator packs snagentic ships and those under the workspace's pack paths " +
    "(snagentic.yaml accelerators.paths), with their processes and modules (ADR-0026, ADR-0038, ADR-0084). " +
    "A pack that is not valid is named with its problems and does not hide the others.",
  input: z.object({}),
  output: z.object({
    packs: z.array(PackSummary).readonly(),
    invalid: z
      .array(z.object({ id: z.string(), problems: z.array(z.string()).readonly() }))
      .readonly()
      .describe("packs that are not valid, each with what is wrong with it"),
  }),
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  async handle(_input, context) {
    return surveyPacks(context.packs);
  },
  render(output) {
    if (output.packs.length === 0 && output.invalid.length === 0) return "no accelerator packs";
    return [
      ...output.packs.flatMap((p) => [
        `${p.id} ${p.version}`,
        ...(p.summary === null ? [] : [`  ${p.summary}`]),
        ...p.modules.map((m) => `  module   ${m.id}  ${m.label}`),
        ...p.processes.map((g) => `  process  ${g.id} (${g.label}): ${g.modules.join(", ")}`),
      ]),
      ...output.invalid.flatMap((p) => [
        `${p.id}: not valid`,
        ...p.problems.map((problem) => `  problem  ${problem}`),
      ]),
      ...(output.invalid.length === 0 ? [] : [`next: ${INVALID_PACK_HINT}`]),
    ].join("\n");
  },
  // A listing that leaves a pack out is not a clean one, for a script that reads only the code.
  exitCode: (output) => (output.invalid.length === 0 ? 0 : 1),
});
