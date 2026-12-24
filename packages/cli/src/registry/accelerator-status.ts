import { getInstance, hasAccess, InstanceName, packStatus, VERSION } from "@snagentic/core";
import { z } from "zod";
import { installInputOf, SelectionInput, selectionOf, waitingLines } from "./accelerator-schemas";
import { type Status, StatusOutput } from "./accelerator-status-output";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { workspaceRoot } from "./workspace-root";

const stateOf = (m: Status["modules"][number]) => (m.installed ? "installed" : m.state);

function moduleLines(modules: Status["modules"]): string[] {
  const states = Math.max(...modules.map((m) => stateOf(m).length));
  const ids = Math.max(...modules.map((m) => m.id.length));
  return modules.flatMap((m) => [
    `${stateOf(m).padEnd(states)}  ${m.id.padEnd(ids)}  ${m.label}${m.report === null ? "" : `  (${m.report})`}`,
    ...m.components.map((c) => `  ${c.kind} ${c.id}: ${c.state}`),
    ...(m.waitsOn.length === 0 ? [] : [`  waits on: ${m.waitsOn.join(", ")}`]),
  ]);
}

// The processes to pick from, each with when to pick it.
function processLines(processes: Status["processes"]): string[] {
  if (processes.length === 0) return [];
  const ids = Math.max(...processes.map((p) => p.id.length));
  return [
    "processes, to install by with --processes:",
    ...processes.map(
      (p) => `  ${p.id.padEnd(ids)}  ${p.label}${p.when === undefined ? "" : `. ${p.when}`}`,
    ),
  ];
}

// What --demo brings besides the pack's demo rows: said before the choice (ADR-0048).
function demoLines(demo: Status["needs"][number]["demo"]): string[] {
  const parts = [
    ...((demo?.modules ?? []).length === 0 ? [] : [`demo modules: ${demo?.modules.join(", ")}`]),
    ...((demo?.applications ?? []).length === 0
      ? []
      : [`store applications with their own demo data: ${demo?.applications.join(", ")}`]),
  ];
  return parts.length === 0 ? [] : [`  --demo also brings ${parts.join("; ")}`];
}

function needLines(need: Status["needs"][number], instance: string): string[] {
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
function continueCommand(input: NonNullable<NonNullable<Status["unfinished"]>["continueWith"]>) {
  return [
    `snagentic accelerator install ${input.pack} ${input.instance}`,
    ...(input.profile === undefined ? [] : [`--profile ${shell(input.profile)}`]),
    ...(input.processes === undefined
      ? []
      : [`--processes ${input.processes.map(shell).join(" ")}`]),
    ...(input.modules === undefined ? [] : [`--modules ${input.modules.map(shell).join(" ")}`]),
    ...(input.demo ? ["--demo"] : []),
    ...(input.data === undefined ? [] : [`--data ${shell(input.data)}`]),
    ...(input.domain === undefined ? [] : [`--domain ${shell(input.domain)}`]),
    ...(input.licences === undefined ? [] : [`--licences ${input.licences.map(shell).join(" ")}`]),
    `--confirm ${input.confirm}`,
  ].join(" ");
}

function unfinishedLines(unfinished: Status["unfinished"]): string[] {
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
      "processes or modules, also say what their install needs from you first: a sign-in, the " +
      "client's licences, a data source, a domain. Names an install that has not finished.",
    effects:
      "Reads pack definitions, the mirrored inventory, the committed install reports and the " +
      "keychain (to say whether a sign-in is stored); does not call the instance.",
    examples: [["accelerator", "status", "itsm", "dev"]],
    options: {
      profile: "say what installing this profile's modules needs",
      processes: "say what installing these processes needs",
      modules: "say what installing these modules (with what they need) needs",
    },
  },
  group: "accelerator",
  name: "status",
  description:
    "A pack's modules on an instance, for choosing what to install (ADR-0071): each module " +
    "installed (as the committed install reports show), ready, needs-components, not-entitled " +
    "or blocked; with processes or modules, what an install of that selection still needs " +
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
    without: z
      .array(z.string())
      .optional()
      .describe("modules to leave out of the processes, with what needs them"),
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
        ...(input.without === undefined ? {} : { without: input.without }),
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
      ...processLines(output.processes),
      ...output.unknown.map((u) => `unknown: ${u}`),
      ...(output.selected.length === 0 ? [] : [`selected: ${output.selected.join(", ")}`]),
      ...waitingLines(output.waiting),
      ...output.needs.flatMap((need) => needLines(need, output.instance)),
      ...unfinishedLines(output.unfinished),
    ].join("\n");
  },
  exitCode: (output) => (output.unknown.length > 0 ? 1 : 0),
});
