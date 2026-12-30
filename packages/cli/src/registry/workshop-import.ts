import { type ImportQuery, InvalidInputError, importLists } from "@snagentic/core";
import { z } from "zod";
import { resolvePath } from "./init";
import { defineUseCase, type UseCaseContext } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { ClientWorkshopView, workshopDependencies } from "./workshop-view";

const Match = z.array(
  z.object({
    sheet: z.string(),
    list: z.string().nullable(),
    columns: z.record(z.string(), z.string()).optional(),
  }),
);

const Input = z.object({
  pack: z.string().describe("the accelerator"),
  client: z.string().describe("the client's name"),
  workbook: z.string().optional().describe("the client's .xlsx file"),
  content: z.string().optional().describe("the file itself as base64, in place of its path"),
  list: z.string().optional().describe("the list --rows are for, by its name"),
  rows: z.string().optional().describe("rows copied from a spreadsheet, in place of a file"),
  match: z
    .string()
    .optional()
    .describe(
      'what to correct of the match, as JSON: [{"sheet":"Staff","list":"People","columns":' +
        '{"Login":"User ID"}}]; a null list leaves the sheet out, an empty column leaves it out',
    ),
  take: z.boolean().optional().describe("take the rows; without it, only say what would change"),
});

type Input = z.output<typeof Input>;

function choicesOf(match: string | undefined): ImportQuery["choices"] {
  if (match === undefined) return [];
  try {
    return Match.parse(JSON.parse(match)).map(({ sheet, list, columns }) => ({
      ...{ sheet, list },
      ...(columns === undefined ? {} : { columns }),
    }));
  } catch {
    throw new InvalidInputError("--match is a JSON list of sheets, each with its list and columns");
  }
}

async function contentOf(input: Input, context: UseCaseContext): Promise<Uint8Array | null> {
  if (input.content !== undefined) return new Uint8Array(Buffer.from(input.content, "base64"));
  if (input.workbook === undefined) return null;
  const path = resolvePath(input.workbook, context.host);
  const content = await context.workshop.binary.read(path);
  if (content === null) throw new InvalidInputError(`there is no file ${path}`);
  return content;
}

async function sourceOf(input: Input, context: UseCaseContext): Promise<ImportQuery["from"]> {
  const { list, rows } = input;
  const content = await contentOf(input, context);
  if (content !== null && rows === undefined) return { kind: "workbook", content };
  if (content === null && rows !== undefined && list !== undefined) {
    return { kind: "rows", list, table: context.workshop.copiedCells(rows) };
  }
  throw new InvalidInputError("give the client's workbook, or a --list with its --rows");
}

export const workshopImport = defineUseCase({
  help: {
    summary: "Take a client's lists from their Excel file",
    section: "Additional workflows",
    group: HELP_GROUPS.workshop,
    details:
      "Say which list each sheet is, how its columns match and how many rows are new or changed; " +
      "with --take, keep them. Sheets and columns are matched by name, so an older file or the " +
      "client's own works too. Only values are read: nothing in the file is run.",
    effects:
      "With --take, writes the client's answers on this computer, outside git; does not call an " +
      "instance.",
    examples: [
      ["workshop", "import", "itsm", "Acme", "acme.xlsx"],
      ["workshop", "import", "itsm", "Acme", "acme.xlsx", "--take"],
    ],
  },
  group: "workshop",
  name: "import",
  description:
    "Read a client's Excel workbook, or rows copied from one, into their lists (ADR-0092): first " +
    "what each sheet would change, then with take the rows themselves.",
  input: Input,
  output: z.object({
    sheets: z
      .array(
        z.object({
          sheet: z.string(),
          list: z.string().nullable().describe("null: no list looks like it, or it is left out"),
          columns: z
            .array(
              z.object({ heading: z.string(), label: z.string().nullable(), sample: z.string() }),
            )
            .readonly(),
          missing: z.array(z.string()).readonly().describe("the list's columns it does not have"),
          rows: z.number(),
          added: z.number(),
          changed: z.number(),
          same: z.number(),
        }),
      )
      .readonly(),
    client: ClientWorkshopView.nullable().describe("the workshop with the rows; null until taken"),
  }),
  flags: {
    readOnly: false,
    destructive: false,
    requiresDevelopmentInstance: false,
    lock: "none",
  },
  mcp: false,
  arguments: ["pack", "client", "workbook"],
  async handle(input, context) {
    const { pack, client, take = false } = input;
    const [from, choices] = [await sourceOf(input, context), choicesOf(input.match)];
    const { workbooks } = context.workshop;
    const deps = { ...(await workshopDependencies(context)), workbooks };
    return importLists(deps, { pack, client, from, choices, take });
  },
  render: ({ sheets, client }) =>
    [
      ...sheets.map(({ sheet, list, added, changed, same, missing }) =>
        list === null
          ? `${sheet}: not taken, no list looks like it`
          : `${sheet} is ${list}: ${added} new, ${changed} changed, ${same} the same${missing.length === 0 ? "" : `; it has no ${missing.join(", ")}`}`,
      ),
      client === null
        ? "nothing was kept: add --take to keep these rows"
        : `kept in ${client.file}`,
    ].join("\n"),
  exitCode: () => 0,
});
