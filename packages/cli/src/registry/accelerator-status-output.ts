import { INSTANCE_KINDS } from "@snagentic/core";
import { z } from "zod";
import { Components, Waiting } from "./accelerator-schemas";

// What accelerator status answers: a pack's modules on an instance, and what a selection needs.

const Module = z.object({
  id: z.string(),
  label: z.string(),
  dependsOn: z.array(z.string()).readonly(),
  installed: z.boolean().describe("as the install reports committed in this workspace show"),
  report: z.string().nullable().describe("the report that shows it installed"),
  state: z
    .enum(["ready", "needs-components", "not-entitled", "blocked", "unknown", "not-ready"])
    .describe("not-ready: its process is still being finished (ADR-0089)"),
  installable: z.boolean(),
  components: Components.describe("its components that are not active on the instance"),
  waitsOn: z.array(z.string()).readonly(),
  process: z.string().nullable().describe("the pack's process it belongs to"),
  licences: z
    .array(z.string())
    .readonly()
    .describe("the licences it needs: its components' and those of the modules it depends on"),
  licenceGroup: z
    .string()
    .nullable()
    .describe("the licence it is listed under: the last of those it needs, in the pack's order"),
  demo: z.boolean(),
  summary: z.string().nullable().describe("what it provides: the opening of its sheet"),
});

const Named = z.object({ id: z.string(), label: z.string() });

const Licence = Named.extend({
  includes: z
    .array(z.string())
    .readonly()
    .optional()
    .describe("every licence it includes: stating it states them (ADR-0089)"),
});

const Process = Named.extend({
  when: z.string().optional().describe("when a client picks it, in one line"),
  follows: z
    .literal(true)
    .optional()
    .describe("it adds only the modules whose needs are picked or installed (ADR-0084)"),
  notReady: z
    .string()
    .optional()
    .describe("why nobody should pick it yet: only its modules' names install it (ADR-0089)"),
});

const Need = z.object({
  kind: z.enum(["sign-in", "licences", "data-source", "domain"]),
  licences: z.array(Licence).readonly().optional().describe("the licences the selection needs"),
  domains: z.array(z.string()).readonly().optional().describe("the domains to choose from"),
  demo: z
    .object({
      modules: z.array(z.string()).readonly(),
      applications: z.array(z.string()).readonly(),
    })
    .optional()
    .describe(
      "what --demo brings for the selection: its demo modules, and the store applications installed with their own demo data",
    ),
});

const Unfinished = z.object({
  planId: z.string(),
  startedAt: z.string(),
  pack: z.string().nullable(),
  modules: z.array(z.string()).readonly(),
  done: z.number().describe("steps that finished"),
  last: z
    .object({
      step: z.string(),
      outcome: z.enum(["done", "skipped", "stopped"]),
      detail: z.string(),
    })
    .nullable(),
  says: z.string().nullable().describe("what its stop means, in plain words"),
  continueWith: z
    .object({
      pack: z.string(),
      instance: z.string(),
      processes: z.array(z.string()).optional(),
      modules: z.array(z.string()).optional(),
      demo: z.boolean(),
      data: z.string().optional(),
      domain: z.string().optional(),
      licences: z.array(z.string()).optional(),
      keepApps: z.boolean().optional(),
      confirm: z.string(),
    })
    .nullable()
    .describe(
      "the accelerator install input that continues it; null where its journal does not hold what it was asked",
    ),
});

const ChoiceOutput = z.object({
  processes: z
    .array(
      z.object({
        id: z.string(),
        installed: z.number(),
        modules: z
          .array(
            z.object({
              id: z.string(),
              on: z.boolean().describe("it would be installed, picked or needed"),
              waitsOn: z.array(z.string()).readonly().describe("modules left out that it needs"),
              waits: z.string().nullable().describe("why a process that follows leaves it out"),
            }),
          )
          .readonly(),
        unlicensed: z.number().describe("its modules that need a licence not stated"),
        count: z.number().describe("its modules that would be installed"),
        brings: z.array(z.object({ id: z.string(), count: z.number() })).readonly(),
        neededBy: z.array(z.string()).readonly(),
      }),
    )
    .readonly(),
  modules: z.array(z.string()).readonly().describe("the modules to ask accelerator install for"),
  total: z.number().describe("modules to install, with what they need"),
  selected: z
    .array(z.string())
    .readonly()
    .describe("those modules with everything they depend on, installed or not"),
  needs: z.array(Need).readonly().describe("what their install still needs from the person"),
});

export const StatusOutput = z.object({
  pack: z.string(),
  version: z.string(),
  summary: z.string().nullable().describe("what the pack provides: the opening of its sheet"),
  instance: z.string(),
  kind: z.enum(INSTANCE_KINDS),
  username: z.string(),
  processes: z.array(Process).readonly().describe("the pack's processes, in its order"),
  licences: z.array(Licence).readonly().describe("the licences its modules need, in its order"),
  pulled: z.boolean().describe("whether the mirror holds the instance's components"),
  modules: z.array(Module).readonly(),
  selected: z.array(z.string()).readonly(),
  unknown: z.array(z.string()).readonly(),
  waiting: Waiting,
  needs: z.array(Need).readonly(),
  unfinished: Unfinished.nullable(),
  choice: ChoiceOutput.nullable().describe(
    "with processes: what the choice comes to, process by process (ADR-0084)",
  ),
});

export type Status = z.output<typeof StatusOutput>;
