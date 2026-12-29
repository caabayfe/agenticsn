import {
  type ComparedLists,
  findRecords,
  type InstanceName,
  type KeysetPager,
  LIST_KINDS,
} from "@snagentic/core";
import { z } from "zod";
import type { UseCaseContext } from "./use-case";
import { workshopDependencies } from "./workshop-view";

// A client's lists against their instance, as compare and load give them (ADR-0092).

export const Explained = z.array(z.object({ name: z.string(), why: z.string() })).readonly();

const Compared = z.object({
  name: z.string(),
  kind: z
    .enum(LIST_KINDS)
    .describe(
      "add: its rows are added; later: its module is not installed there; install: an install " +
        "changes it, being a setting of ours; hand: an administrator's work",
    ),
  module: z.string().nullable().describe("the module that takes its rows"),
  given: z.number().describe("the rows the client gave"),
  adds: z.array(z.string()).readonly().describe("the rows that are new, by name"),
  there: z.number().describe("rows whose record is there: nothing of it changes"),
  check: z.number().describe("rows that are there and may still add something the load looks at"),
  left: Explained.describe("rows an administrator has to add"),
  doubles: z
    .array(z.object({ name: z.string(), other: z.string() }))
    .readonly()
    .describe("people whose email another user ID has in ServiceNow"),
  wrong: z
    .array(z.object({ row: z.number(), name: z.string(), why: z.string() }))
    .readonly()
    .describe("rows to correct, or waiting for one that is"),
});

export const ComparedOutput = z.array(Compared).readonly();

export const comparedView = ({ lists }: ComparedLists): z.output<typeof ComparedOutput> =>
  lists.map(({ name, kind, module, given, rows }) => {
    const of = (wanted: string) => rows.filter(({ outcome }) => outcome.kind === wanted).length;
    return {
      ...{ name, kind, module, given },
      adds: rows.filter((r) => r.outcome.kind === "new").map((r) => r.name),
      ...{ there: of("there"), check: of("check") },
      left: rows.flatMap(({ name: row, outcome }) =>
        outcome.kind === "left" ? [{ name: row, why: outcome.why }] : [],
      ),
      doubles: rows.flatMap(({ name: row, outcome }) =>
        outcome.kind === "double" ? [{ name: row, other: outcome.other }] : [],
      ),
      wrong: rows.flatMap(({ row, name: called, outcome }) =>
        outcome.kind === "wrong" ? [{ row, name: called, why: outcome.why }] : [],
      ),
    };
  });

const NOT_ADDED = {
  later: "its module is not installed there",
  install: "an install changes it",
  hand: "for an administrator",
} as const;

export const comparedLines = (lists: z.output<typeof ComparedOutput>): string[] =>
  lists
    .filter((list) => list.given > 0)
    .flatMap((list) => {
      if (list.kind !== "add")
        return [`${list.name}: ${list.given} not added, ${NOT_ADDED[list.kind]}`];
      const { adds, there, check, left, doubles, wrong } = list;
      return [
        `${list.name}: ${adds.length} new, ${there + check} already there, ${left.length} left to a person, ${doubles.length + wrong.length} to correct`,
        ...left.map((r) => `  left to a person: ${r.name}: ${r.why}`),
        ...doubles.map((r) => `  the same person? ${r.name} has the email of ${r.other}`),
        ...wrong.map((r) => `  to correct: row ${r.row}, ${r.name}: ${r.why}`),
      ];
    });

export const ListsInput = {
  pack: z.string().describe("the accelerator"),
  client: z.string().describe("the client's name"),
  instance: z.string().describe("their instance"),
  distinct: z
    .array(z.string())
    .optional()
    .describe("user IDs that are not who has the same email in ServiceNow"),
};

// What the comparison and the load need of an instance they are connected to.
export async function listsDependencies(
  context: UseCaseContext,
  { root, name, pager }: { root: string; name: InstanceName; pager: KeysetPager },
) {
  return {
    ...(await workshopDependencies(context)),
    installed: context.packWorkspace(root, name),
    records: {
      find: (query: Parameters<typeof findRecords>[1], signal: AbortSignal) =>
        findRecords(pager, query, signal),
    },
  };
}
