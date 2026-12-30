import { compareLists } from "@snagentic/core";
import { z } from "zod";
import { connect } from "./connect";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import {
  ComparedOutput,
  comparedLines,
  comparedView,
  ListsInput,
  listsDependencies,
} from "./workshop-lists";

export const workshopCompare = defineUseCase({
  help: {
    summary: "Compare a client's lists with their ServiceNow",
    section: "Additional workflows",
    group: HELP_GROUPS.workshop,
    details:
      "Before anything is loaded, say for each list how many rows are new, are there already, are " +
      "left to an administrator or need correcting, who may be the same person as somebody there, " +
      "and who is there already and would join a new team.",
    effects:
      "Reads the instance, and keeps with the client's answers the names it has; changes nothing " +
      "on the instance.",
    examples: [["workshop", "compare", "itsm", "Acme", "dev"]],
  },
  group: "workshop",
  name: "compare",
  description:
    "What loading a client's lists would do on their instance (ADR-0092): the rows that are new, " +
    "there already, left to a person or to correct. It writes nothing there.",
  input: z.object(ListsInput),
  output: z.object({ client: z.string(), instance: z.string(), lists: ComparedOutput }),
  flags: {
    readOnly: false,
    destructive: false,
    requiresDevelopmentInstance: false,
    lock: "none",
  },
  mcp: false,
  arguments: ["pack", "client", "instance"],
  async handle({ pack, client, instance, distinct = [], joins = [] }, context, run) {
    const connection = await connect(context, instance, run.signal);
    run.progress({ message: `reading what ${connection.name} has` });
    const compared = await compareLists(await listsDependencies(context, connection), {
      ...{ pack, client, distinct, joins, signal: run.signal },
      instance: String(connection.name),
    });
    return { client: compared.client, instance: connection.name, lists: comparedView(compared) };
  },
  render: ({ client, instance, lists }) =>
    [`${client} on ${instance}:`, ...comparedLines(lists)].join("\n"),
  exitCode: () => 0,
});
