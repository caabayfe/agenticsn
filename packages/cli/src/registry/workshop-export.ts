import { join } from "node:path";
import { ClientFolderError, exportLists, InvalidInputError } from "@snagentic/core";
import { z } from "zod";
import { resolvePath } from "./init";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { workshopDependencies } from "./workshop-view";

export const workshopExport = defineUseCase({
  help: {
    summary: "Make an Excel file of a client's lists",
    section: "Additional workflows",
    group: HELP_GROUPS.workshop,
    details:
      "One sheet for each list, with its columns, its drop-downs and the rows given so far. " +
      "Choose everything, what one session asks for, or one list. It is made from the " +
      "accelerator at that moment, so it is always the latest.",
    effects:
      "Writes a new .xlsx on this computer, never over another and never in a git repository; " +
      "does not call an instance.",
    examples: [
      ["workshop", "export", "itsm", "Acme"],
      ["workshop", "export", "itsm", "Acme", "--file", "incident", "--empty"],
    ],
  },
  group: "workshop",
  name: "export",
  description:
    "Make an Excel workbook of a client's lists (ADR-0092): all of them, those one session asks " +
    "for, or one, with the rows so far or empty.",
  input: z.object({
    pack: z.string().describe("the accelerator"),
    client: z.string().describe("the client's name"),
    file: z.string().optional().describe("all, or the session whose lists it holds"),
    list: z.string().optional().describe("only this list, by its name"),
    empty: z.boolean().optional().describe("without the rows given so far"),
    to: z.string().optional().describe("the folder it goes to; the one you are in without it"),
    inline: z
      .boolean()
      .optional()
      .describe("give the file's content in the output and write no file"),
  }),
  output: z.object({
    name: z.string(),
    path: z.string().nullable().describe("where it was written; null with inline"),
    content: z.string().nullable().describe("the file as base64, with inline"),
    lists: z.array(z.string()).readonly(),
    rows: z.number().describe("the client's rows it holds"),
  }),
  flags: {
    readOnly: false,
    destructive: false,
    requiresDevelopmentInstance: false,
    lock: "none",
  },
  mcp: false,
  arguments: ["pack", "client"],
  async handle({ empty = false, inline = false, to = ".", ...query }, context) {
    const { workbooks, binary, clients } = context.workshop;
    const deps = { ...(await workshopDependencies(context)), workbooks };
    const made = await exportLists(deps, { ...query, empty });
    const { name, content, lists, rows } = made;
    const said = { name, lists, rows };
    if (inline) return { ...said, path: null, content: Buffer.from(content).toString("base64") };
    const folder = resolvePath(to, context.host);
    if (await clients.isInsideGitRepository(folder)) throw new ClientFolderError(folder);
    const path = join(folder, name);
    if ((await binary.create(path, content)) === "exists") {
      throw new InvalidInputError(`${path} is there already: move it, or name another folder`);
    }
    return { ...said, path, content: null };
  },
  render: ({ path, name, lists, rows }) =>
    `${path ?? name}: ${lists.join(", ")}${rows === 0 ? ", empty" : `, with ${rows} row(s)`}`,
  exitCode: () => 0,
});
