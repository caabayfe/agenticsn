import { finishWorkshop } from "@snagentic/core";
import { z } from "zod";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { workshopDependencies } from "./workshop-view";

const Output = z.object({
  pack: z.string(),
  client: z.string(),
  folder: z.string().describe("the client's own data, as an install takes it with --data"),
  files: z.number(),
  hand: z.array(z.string()).readonly().describe("what hand-work.md leaves to a person"),
  silent: z.array(z.string()).readonly().describe("the questions whose default was taken"),
});

const twoDigits = (n: number): string => String(n).padStart(2, "0");

// The person's own time, as a folder's name.
const stamp = (at: Date): string =>
  [
    at.getFullYear(),
    twoDigits(at.getMonth() + 1),
    twoDigits(at.getDate()),
    [at.getHours(), at.getMinutes(), at.getSeconds()].map(twoDigits).join(""),
  ].join("-");

export const workshopFinish = defineUseCase({
  help: {
    summary: "Make an install's files from a client's answers",
    section: "Additional workflows",
    group: HELP_GROUPS.workshop,
    details:
      "Once nothing is open, write the client's data as an install takes it, with decisions.md " +
      "for the client to sign and hand-work.md for what is left to a person.",
    effects:
      "Writes a new folder beside the client's answers on this computer, never over another; " +
      "does not call an instance.",
    examples: [["workshop", "finish", "itsm", "Acme"]],
  },
  group: "workshop",
  name: "finish",
  description:
    "Make the data folder an install takes from a client's workshop (ADR-0091), with the page the " +
    "client signs and the work left to a person. Nothing is written while a point is open.",
  input: z.object({
    pack: z.string().describe("the accelerator"),
    client: z.string().describe("the client's name"),
    acceptDefaults: z
      .boolean()
      .optional()
      .describe("take our defaults nobody answered, after the date agreed with the client"),
  }),
  output: Output,
  flags: {
    readOnly: false,
    destructive: false,
    requiresDevelopmentInstance: false,
    lock: "none",
  },
  mcp: false,
  arguments: ["pack", "client"],
  async handle({ pack, client, acceptDefaults = false }, context) {
    const deps = await workshopDependencies(context);
    const at = stamp(context.clock());
    return { pack, ...(await finishWorkshop(deps, { pack, client, acceptDefaults, at })) };
  },
  render: (output) =>
    [
      `the files for ${output.client} are in ${output.folder}`,
      "  decisions.md: what the client signs",
      output.hand.length === 0
        ? "  hand-work.md: nothing is left to do by hand"
        : `  hand-work.md: ${output.hand.length} left to do by hand after the install`,
      ...(output.silent.length === 0
        ? []
        : [`  our default was taken, unanswered: ${output.silent.join(", ")}`]),
      `next: snagentic accelerator validate-data ${output.pack} --data "${output.folder}"`,
    ].join("\n"),
  exitCode: () => 0,
});
