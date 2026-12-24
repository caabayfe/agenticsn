import {
  getInstance,
  hasAccess,
  INSTANCE_KINDS,
  InstanceName,
  packStatus,
  VERSION,
} from "@snagentic/core";
import { z } from "zod";
import { installInputOf, SelectionInput, selectionOf } from "./accelerator-schemas";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { workspaceRoot } from "./workspace-root";

const Module = z.object({
  id: z.string(),
  label: z.string(),
  dependsOn: z.array(z.string()).readonly(),
  installed: z.boolean().describe("as the install reports committed in this workspace show"),
  report: z.string().nullable().describe("the report that shows it installed"),
  state: z.enum(["ready", "needs-components", "not-entitled", "blocked", "unknown"]),
  installable: z.boolean(),
  components: z
    .array(
      z.object({
        kind: z.enum(["plugin", "app"]),
        id: z.string(),
        state: z.enum(["active", "inactive", "available", "missing", "too-old", "upgradable"]),
        version: z.string().nullable(),
        minVersion: z.string().nullable(),
        entitlement: z.enum(["free", "licensed"]),
      }),
    )
    .readonly()
    .describe("its components that are not active on the instance"),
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

const Licence = z.object({ id: z.string(), label: z.string() });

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
      profile: z.string().optional(),
      modules: z.array(z.string()).optional(),
      demo: z.boolean(),
      data: z.string().optional(),
      domain: z.string().optional(),
      licences: z.array(z.string()).optional(),
      confirm: z.string(),
    })
    .nullable()
    .describe(
      "the accelerator install input that continues it; null where its journal does not hold what it was asked",
    ),
});

const StatusOutput = z.object({
  pack: z.string(),
  version: z.string(),
  summary: z.string().nullable().describe("what the pack provides: the opening of its sheet"),
  instance: z.string(),
  kind: z.enum(INSTANCE_KINDS),
  username: z.string(),
  processes: z.array(Licence).readonly().describe("the pack's processes, in its order"),
  licences: z.array(Licence).readonly().describe("the licences its modules need, in its order"),
  profiles: z.record(z.string(), z.array(z.string()).readonly()),
  pulled: z.boolean().describe("whether the mirror holds the instance's components"),
  modules: z.array(Module).readonly(),
  selected: z.array(z.string()).readonly(),
  unknown: z.array(z.string()).readonly(),
  needs: z.array(Need).readonly(),
  unfinished: Unfinished.nullable(),
});

type Output = z.output<typeof StatusOutput>;

const stateOf = (m: z.output<typeof Module>) => (m.installed ? "installed" : m.state);

function moduleLines(modules: Output["modules"]): string[] {
  const states = Math.max(...modules.map((m) => stateOf(m).length));
  const ids = Math.max(...modules.map((m) => m.id.length));
  return modules.flatMap((m) => [
    `${stateOf(m).padEnd(states)}  ${m.id.padEnd(ids)}  ${m.label}${m.report === null ? "" : `  (${m.report})`}`,
    ...m.components.map((c) => `  ${c.kind} ${c.id}: ${c.state}`),
    ...(m.waitsOn.length === 0 ? [] : [`  waits on: ${m.waitsOn.join(", ")}`]),
  ]);
}

// What --demo brings besides the pack's demo rows: said before the choice (ADR-0048).
function demoLines(demo: Output["needs"][number]["demo"]): string[] {
  const parts = [
    ...((demo?.modules ?? []).length === 0 ? [] : [`demo modules: ${demo?.modules.join(", ")}`]),
    ...((demo?.applications ?? []).length === 0
      ? []
      : [`store applications with their own demo data: ${demo?.applications.join(", ")}`]),
  ];
  return parts.length === 0 ? [] : [`  --demo also brings ${parts.join("; ")}`];
}

function needLines(need: Output["needs"][number], instance: string): string[] {
  switch (need.kind) {
    case "sign-in":
      return [`needs: a sign-in (snagentic auth login ${instance})`];
    case "licences":
      return [
        `needs: the client's licences (--licences; the selection needs ${(need.licences ?? []).map((l) => `${l.id}: ${l.label}`).join(", ")})`,
      ];
    case "data-source":
      return [
        "needs: a data source (--data <folder> for the client's own data, or --demo for the pack's fictional demo data)",
        ...demoLines(need.demo),
      ];
    default:
      return [`needs: a domain (--domain, one of: ${(need.domains ?? []).join(", ")})`];
  }
}

const shell = (value: string) => (/\s/.test(value) ? `"${value}"` : value);

// The command that continues a stopped install: what it was asked, and the plan it approved.
function continueCommand(input: NonNullable<NonNullable<Output["unfinished"]>["continueWith"]>) {
  return [
    `snagentic accelerator install ${input.pack} ${input.instance}`,
    ...(input.profile === undefined ? [] : [`--profile ${shell(input.profile)}`]),
    ...(input.modules === undefined ? [] : [`--modules ${input.modules.map(shell).join(" ")}`]),
    ...(input.demo ? ["--demo"] : []),
    ...(input.data === undefined ? [] : [`--data ${shell(input.data)}`]),
    ...(input.domain === undefined ? [] : [`--domain ${shell(input.domain)}`]),
    ...(input.licences === undefined ? [] : [`--licences ${input.licences.map(shell).join(" ")}`]),
    `--confirm ${input.confirm}`,
  ].join(" ");
}

function unfinishedLines(unfinished: Output["unfinished"]): string[] {
  if (unfinished === null) return [];
  const what = `${unfinished.pack ?? "a pack"} (${unfinished.modules.join(", ")})`;
  const at =
    unfinished.last === null
      ? "has not finished"
      : `${unfinished.last.outcome === "stopped" ? "stopped at" : "has not finished after"} ${unfinished.last.step}: ${unfinished.last.detail}`;
  return [
    `unfinished: the install of ${what} started ${unfinished.startedAt} ${at}`,
    unfinished.continueWith === null
      ? "  run the same accelerator install again to continue"
      : `  continue with: ${continueCommand(unfinished.continueWith)}`,
  ];
}

export const acceleratorStatus = defineUseCase({
  help: {
    summary: "Show a pack's modules on an instance",
    section: "Additional workflows",
    group: HELP_GROUPS.accelerator,
    details:
      "Show each module of a pack on an instance: installed, ready, or what it lacks. With a " +
      "profile or modules, also say what their install needs from you first: a sign-in, the " +
      "client's licences, a data source, a domain. Names an install that has not finished.",
    effects:
      "Reads pack definitions, the mirrored inventory, the committed install reports and the " +
      "keychain (to say whether a sign-in is stored); does not call the instance.",
    examples: [["accelerator", "status", "itsm", "dev"]],
    options: {
      profile: "say what installing this profile's modules needs",
      modules: "say what installing these modules (with what they need) needs",
    },
  },
  group: "accelerator",
  name: "status",
  description:
    "A pack's modules on an instance, for choosing what to install (ADR-0071): each module " +
    "installed (as the committed install reports show), ready, needs-components, not-entitled " +
    "or blocked; with a profile or modules, what an install of that selection still needs " +
    "(sign-in, licences, data source, domain); and an install that has not finished. Reads the " +
    "mirror and the workspace only, never the instance.",
  input: z.object({
    pack: z.string(),
    instance: z.string(),
    ...SelectionInput,
    licences: z
      .array(z.string())
      .optional()
      .describe("the client's licences, once known: they are then not asked for"),
  }),
  output: StatusOutput,
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  arguments: ["pack", "instance"],
  async handle(input, context) {
    const root = await workspaceRoot(context);
    const name = InstanceName.parse(input.instance);
    const profile = await getInstance(root, name, context.profiles);
    const { pack, ...status } = await packStatus(
      {
        packs: context.packs,
        inventory: context.inventory,
        workspace: context.packWorkspace(root, name),
        journal: context.installJournal(root, name),
      },
      {
        ...selectionOf(input),
        pack: input.pack,
        instance: { root, name: String(name) },
        snagentic: VERSION,
        signedIn: await hasAccess(profile, context.credentials),
        ...(input.licences === undefined ? {} : { licences: input.licences }),
      },
    );
    const { unfinished } = status;
    return {
      ...status,
      unfinished:
        unfinished === null
          ? null
          : {
              ...unfinished,
              continueWith:
                unfinished.request === null || unfinished.pack === null
                  ? null
                  : {
                      pack: unfinished.pack,
                      instance: profile.name,
                      ...installInputOf(unfinished.request),
                      confirm: unfinished.planId,
                    },
            },
      pack: pack.id,
      version: pack.version,
      instance: profile.name,
      kind: profile.kind,
      username: profile.auth.username,
    };
  },
  render(output) {
    const head = `${output.pack} ${output.version} on ${output.instance} (${output.kind}, as ${output.username})`;
    return [
      head,
      ...(output.pulled
        ? []
        : [`not pulled yet: run snagentic pull ${output.instance} to see each module's state`]),
      ...moduleLines(output.modules),
      "installed: as the install reports committed in this workspace show",
      ...output.unknown.map((u) => `unknown: ${u}`),
      ...(output.selected.length === 0 ? [] : [`selected: ${output.selected.join(", ")}`]),
      ...output.needs.flatMap((need) => needLines(need, output.instance)),
      ...unfinishedLines(output.unfinished),
    ].join("\n");
  },
  exitCode: (output) => (output.unknown.length > 0 ? 1 : 0),
});
