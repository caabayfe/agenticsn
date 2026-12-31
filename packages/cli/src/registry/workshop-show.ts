import { clientWorkshop, workshopSummary } from "@snagentic/core";
import { z } from "zod";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { ClientWorkshopView, renderClient, workshopDependencies } from "./workshop-view";

const Part = z.object({ at: z.string(), what: z.string(), how: z.string() });
const Texts = z.array(z.string()).readonly();

const Output = z.object({
  pack: z.string(),
  version: z.string(),
  title: z.string(),
  prepare: Texts.describe("what to have ready before the first session"),
  agenda: z.array(Part).readonly().describe("how each process session runs"),
  differently: Texts.describe("what to do, in this order, when the client works differently"),
  promise: Texts.describe("what nobody should promise"),
  folder: z.string().describe("where the clients' answers are kept, on this computer"),
  clients: Texts.describe("the clients it was started with"),
  files: z
    .array(z.object({ id: z.string(), title: z.string(), lists: Texts }))
    .readonly()
    .describe("the Excel files of a client's lists: everything, and each session's"),
  made: z
    .array(z.object({ client: z.string(), at: z.string(), folder: z.string() }))
    .readonly()
    .describe("the files made for an install, the newest first"),
  client: ClientWorkshopView.nullable(),
});

type Output = z.output<typeof Output>;

function render(output: Output): string {
  if (output.client !== null) return renderClient(output.client);
  return [
    `${output.title} (${output.pack} ${output.version})`,
    output.clients.length === 0 ? "no client yet" : `clients: ${output.clients.join(", ")}`,
    `kept in ${output.folder}`,
  ].join("\n");
}

export const workshopShow = defineUseCase({
  help: {
    summary: "Show a client workshop and what is still open",
    section: "Additional workflows",
    group: HELP_GROUPS.workshop,
    details:
      "An accelerator's workshop says what to show a client in each session, what to ask, and " +
      "our own answer to it. With a client's name, list what they decided and what is open.",
    effects: "Reads the pack and the client's answers on this computer; does not call an instance.",
    examples: [
      ["workshop", "show", "itsm"],
      ["workshop", "show", "itsm", "Acme"],
    ],
  },
  group: "workshop",
  name: "show",
  description:
    "An accelerator's client workshop (ADR-0091): its sessions, questions and lists, and with a " +
    "client's name their answers and every point still open.",
  input: z.object({
    pack: z.string().describe("the accelerator"),
    client: z.string().optional().describe("the client's name; without one, lists the clients"),
  }),
  output: Output,
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  arguments: ["pack", "client"],
  async handle({ pack, client }, context) {
    const deps = await workshopDependencies(context);
    const summary = await workshopSummary(deps, pack);
    const { title, prepare, agenda, differently, promise } = summary.workshop;
    return {
      ...{ pack: summary.pack, version: summary.version, title, prepare, agenda, differently },
      promise,
      folder: summary.folder,
      clients: summary.clients,
      files: summary.files,
      made: summary.made,
      client: client === undefined ? null : await clientWorkshop(deps, { pack, client }),
    };
  },
  render,
  exitCode: () => 0,
});
