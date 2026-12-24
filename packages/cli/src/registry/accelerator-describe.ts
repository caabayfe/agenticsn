import { describePack, sheetPath } from "@snagentic/core";
import { z } from "zod";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";

const Spans = z
  .array(
    z.object({
      text: z.string(),
      strong: z.boolean(),
      emphasis: z.boolean(),
      code: z.boolean(),
      href: z.string().nullable().describe("the http or https address it links to"),
    }),
  )
  .readonly();

// A flat list: a list item carries its depth and a quoted paragraph is marked (ADR-0073).
const Block = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("heading"), level: z.number(), spans: Spans }),
  z.object({ kind: z.literal("paragraph"), quoted: z.boolean(), spans: Spans }),
  z.object({ kind: z.literal("item"), depth: z.number(), ordered: z.boolean(), spans: Spans }),
  z.object({
    kind: z.literal("table"),
    head: z.array(Spans).readonly(),
    rows: z.array(z.array(Spans).readonly()).readonly(),
  }),
  z.object({ kind: z.literal("code"), language: z.string(), text: z.string() }),
  // A flow the sheet draws (ADR-0074): a Mermaid flowchart of steps and lines, read.
  z.object({
    kind: z.literal("diagram"),
    direction: z.enum(["right", "down"]).describe("the way its authors drew it"),
    steps: z
      .array(
        z.object({
          id: z.string(),
          text: z.string(),
          shape: z.enum(["box", "question", "round"]),
        }),
      )
      .readonly(),
    lines: z
      .array(
        z.object({
          from: z.string().describe("a step's id"),
          to: z.string().describe("a step's id; the same one where a step leads back to itself"),
          text: z.string().describe("what the line says; empty where it says nothing"),
          dotted: z.boolean(),
        }),
      )
      .readonly(),
    text: z.string().describe("the diagram as its authors wrote it"),
  }),
]);

export const SheetBlocks = z.array(Block).readonly();

// A sheet's sections (ADR-0075). The part is named for a module's sheet, by the titles the
// packs' sheets share; any other section, and every one of a pack's own sheet, is `other`.
const Section = z.object({
  title: z.string().describe("the heading as written, as plain text"),
  part: z
    .enum([
      "purpose",
      "flow",
      "settings",
      "needs",
      "delivered",
      "data",
      "story",
      "steps",
      "tests",
      "limits",
      "troubleshooting",
      "other",
    ])
    .describe("what the section is about"),
  from: z.number().describe("the place of its heading in the blocks"),
  to: z.number().describe("the place after its last block"),
});

export const acceleratorDescribe = defineUseCase({
  help: {
    summary: "Show what a pack or a module provides",
    section: "Additional workflows",
    group: HELP_GROUPS.accelerator,
    details:
      "Print the sheet a pack keeps for one of its modules (modules/<module>/README.md), or " +
      "the pack's own README without a module: what it provides, what it delivers and how " +
      "it is switched.",
    effects: "Reads the pack's own files; does not call the instance.",
    examples: [
      ["accelerator", "describe", "itsm", "incident-core"],
      ["accelerator", "describe", "itsm"],
    ],
  },
  group: "accelerator",
  name: "describe",
  description:
    "What an accelerator pack or one of its modules provides, as its sheet says it (ADR-0073): " +
    "the summary (the sheet's opening), the Markdown, and the same text as blocks for an " +
    "interface that shows it. A flow the sheet draws as a Mermaid flowchart is a block of its " +
    "steps and lines (ADR-0074). Its sections are given too, each with the part of the module " +
    "it is about (ADR-0075). An install does not read sheets.",
  input: z.object({
    pack: z.string(),
    module: z.string().optional().describe("the module; omit for the pack's own sheet"),
  }),
  output: z.object({
    pack: z.string(),
    version: z.string(),
    module: z.string().nullable(),
    label: z.string().describe("the module's label, or the pack's id"),
    summary: z.string().nullable().describe("the sheet's opening, as plain text"),
    markdown: z.string().describe("the sheet as written; empty where there is none"),
    blocks: SheetBlocks,
    sections: z.array(Section).readonly(),
  }),
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  arguments: ["pack", "module"],
  async handle(input, context) {
    return describePack(
      { packs: context.packs, sheets: context.sheets },
      { pack: input.pack, ...(input.module === undefined ? {} : { module: input.module }) },
    );
  },
  render(output) {
    if (output.markdown.trim() !== "") return output.markdown.trimEnd();
    const path = sheetPath(output.module ?? undefined);
    return `${output.label}: nothing says what it provides yet (no ${path} in the pack)`;
  },
  exitCode: () => 0,
});
