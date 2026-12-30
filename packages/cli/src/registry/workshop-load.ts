import { DataDomainError, InstanceError, loadLists, resolveDataDomain } from "@snagentic/core";
import { z } from "zod";
import { connectForWrite } from "./connect";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { Explained, ListsInput, listsDependencies } from "./workshop-lists";
import { stamp } from "./workshop-view";

export const workshopLoad = defineUseCase({
  help: {
    summary: "Add a client's lists to their development instance",
    section: "Additional workflows",
    group: HELP_GROUPS.workshop,
    details:
      "Compare the lists with the instance, then add the rows that are new. It only adds: a record " +
      "that is there stays as it is, so it is safe on an instance in use, and loading again adds " +
      "what is new since. A row ServiceNow refuses does not stop the others.",
    effects:
      "With --confirm, adds records to the development instance; keeps what it added, with each " +
      "record's id, beside the client's answers.",
    examples: [["workshop", "load", "itsm", "Acme", "dev", "--confirm"]],
  },
  group: "workshop",
  name: "load",
  description:
    "Add the new rows of a client's lists to their development instance through the pack's import " +
    "sets (ADR-0092). Nothing that is there changes; rows that would change it are left to a person.",
  input: z.object({
    ...ListsInput,
    domain: z
      .string()
      .optional()
      .describe("the domain the data goes into, on an instance that separates data by domain"),
    confirm: z.boolean().default(false).describe("confirm that this writes records"),
  }),
  output: z.object({
    client: z.string(),
    instance: z.string(),
    lists: z
      .array(
        z.object({
          name: z.string(),
          added: z.array(z.string()).readonly().describe("the rows that added a record, by name"),
          left: Explained.describe("rows an administrator has to add"),
          failed: z
            .array(z.object({ name: z.string(), why: z.string(), action: z.string() }))
            .readonly()
            .describe("rows ServiceNow did not take"),
          waiting: z.number().describe("rows that need an answer or a correction first"),
        }),
      )
      .readonly(),
    records: z.number().describe("the records added, in every table"),
    folder: z.string().nullable().describe("where added.csv lists them; null when none was"),
    complete: z.boolean(),
  }),
  flags: { readOnly: false, destructive: true, requiresDevelopmentInstance: true },
  mcp: false,
  arguments: ["pack", "client", "instance"],
  async handle({ distinct = [], joins = [], ...input }, context, run) {
    const { pack, client, instance, confirm, domain: named } = input;
    const connection = await connectForWrite(context, instance, run.signal);
    const { root, name, reader } = connection;
    if (reader.imports === undefined) {
      throw new InstanceError("this connection cannot load data through import sets");
    }
    const domains = await context.inventory.read(root, String(name), "domains");
    const { domain, problems } = resolveDataDomain(domains, named, String(name));
    const [problem] = problems;
    if (problem !== undefined) throw new DataDomainError(problem);
    const deps = { ...(await listsDependencies(context, connection)), importer: reader.imports };
    run.progress({ message: `reading what ${name} has` });
    const loaded = await loadLists(deps, {
      ...{ pack, client, distinct, joins, confirm, domain, signal: run.signal },
      instance: String(name),
      at: stamp(context.clock()),
      loading: (what, rows) => run.progress({ message: `adding ${what}: ${rows} row(s)` }),
    });
    const { before, lists, added, folder, complete } = loaded;
    return {
      ...{ client: before.client, instance: name, lists, folder, complete },
      records: added.length,
    };
  },
  render: ({ client, instance, lists, records, folder, complete }) =>
    [
      `${client} on ${instance}: ${records} record(s) added`,
      ...lists.flatMap(({ name, added, left, failed, waiting }) => [
        ...(added.length === 0 ? [] : [`${name}: ${added.length} added`]),
        ...left.map((r) => `  left to a person: ${name}, ${r.name}: ${r.why}`),
        ...failed.map((r) => `  not taken: ${name}, ${r.name}: ${r.why}. ${r.action}`),
        ...(waiting === 0 ? [] : [`${name}: ${waiting} waiting for an answer or a correction`]),
      ]),
      ...(folder === null ? [] : [`each record added, with its id: ${folder}`]),
      ...(complete ? [] : ["not complete: correct the rows not taken, then load again"]),
    ].join("\n"),
  exitCode: ({ complete }) => (complete ? 0 : 1),
});
