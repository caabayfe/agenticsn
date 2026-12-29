import { DataDomainError, InstanceError, loadData, resolveDataDomain } from "@snagentic/core";
import { z } from "zod";
import { DataSourceInput, dataSourceOf, SelectionInput, selectionOf } from "./accelerator-schemas";
import { connectForWrite } from "./connect";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";

const Counts = z.object({
  inserted: z.number(),
  updated: z.number(),
  ignored: z.number(),
  skipped: z.number(),
  error: z.number(),
});

export const acceleratorLoad = defineUseCase({
  help: {
    summary: "Load validated pack data on development",
    section: "Additional workflows",
    group: HELP_GROUPS.accelerator,
    details:
      "Validate all templates, then load them through the pack's import-set tables in " +
      "dependency order. Choose --data or --demo. A client's own rows only add: a record that is " +
      "there stays as it is, and loading again adds only the rows that are new. Never retries " +
      "writes automatically.",
    effects:
      "With --confirm, loads data onto the development instance; reports failed business keys " +
      "without customer values.",
    examples: [["accelerator", "load", "itsm", "dev", "--demo", "--confirm"]],
  },
  group: "accelerator",
  name: "load",
  description:
    "Load an accelerator pack's data templates (a directory, or the pack's demo set with --demo) into a development instance through the pack's " +
    "import set tables (ADR-0026): every template is validated first and nothing loads until " +
    "all pass; then each entity in order, one row per request, never retried. A client's rows " +
    "only add (ADR-0092). Reports counts, the records added with their ids, and the business " +
    "keys of rows left to a person or failed, never other values. Test and production are loaded on the instance itself.",
  input: z.object({
    pack: z.string(),
    instance: z.string(),
    ...DataSourceInput,
    ...SelectionInput,
    confirm: z.boolean().default(false).describe("confirm that this writes records"),
  }),
  output: z.object({
    instance: z.string(),
    entities: z
      .array(
        z.object({
          entity: z.string(),
          counts: Counts,
          added: z
            .array(z.object({ key: z.string(), sysId: z.string() }))
            .readonly()
            .describe("the records this load created: what a person removes to undo it"),
          left: z
            .array(z.object({ reason: z.string(), rows: z.array(z.string()).readonly() }))
            .readonly()
            .describe("rows that would change what the client has: a person decides them"),
          failed: z.array(z.string()).readonly(),
          problems: z
            .array(
              z.object({
                reason: z.string(),
                action: z.string(),
                rows: z.array(z.string()).readonly(),
              }),
            )
            .readonly()
            .describe("why rows were not taken, by reason: names columns, never values"),
        }),
      )
      .readonly(),
    complete: z.boolean(),
  }),
  flags: { readOnly: false, destructive: true, requiresDevelopmentInstance: true },
  mcp: false,
  arguments: ["pack", "instance"],
  async handle(input, context, run) {
    const { root, name, reader } = await connectForWrite(context, input.instance, run.signal);
    if (reader.imports === undefined) {
      throw new InstanceError("this connection cannot load data through import sets");
    }
    // Every row goes into one domain where the instance separates data by domain (spec 011, 15).
    const domains = await context.inventory.read(root, String(name), "domains");
    const { domain, problems } = resolveDataDomain(domains, input.domain, String(name));
    const [problem] = problems;
    if (problem !== undefined) throw new DataDomainError(problem);
    const result = await loadData(
      {
        packs: context.packs,
        templates: context.dataTemplates,
        importer: reader.imports,
        workspace: context.packWorkspace(root, name),
      },
      {
        pack: input.pack,
        installedOn: String(name),
        source: dataSourceOf(input, context.host.cwd),
        domain,
        confirm: input.confirm,
        signal: run.signal,
        ...selectionOf(input),
      },
    );
    return { instance: name, ...result };
  },
  render(output) {
    return [
      ...output.entities.flatMap((e) => [
        `${e.entity}: ${e.counts.inserted} inserted, ${e.counts.updated} updated, ${e.counts.ignored} unchanged, ${e.counts.skipped + e.counts.error} not taken`,
        ...e.left.flatMap((l) => [
          `  left to a person (${l.rows.length}): ${l.reason}`,
          `    rows: ${l.rows.join(", ")}`,
        ]),
        ...e.problems.flatMap((p) => [
          `  not taken (${p.rows.length}): ${p.reason}`,
          `    rows: ${p.rows.join(", ")}`,
          `    fix: ${p.action}`,
        ]),
      ]),
      output.complete
        ? `loaded into ${output.instance}`
        : "not complete: fix the rows not taken (see the import set rows on the instance), then load again: only what is missing is added",
    ].join("\n");
  },
  exitCode: (output) => (output.complete ? 0 : 1),
});
