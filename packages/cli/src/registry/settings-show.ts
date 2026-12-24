import { readSettings } from "@snagentic/core";
import { z } from "zod";
import { workspacesPlace } from "./init";
import { defineUseCase, type UseCaseContext } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";

export const SettingsView = z.object({
  file: z.string().describe("where the settings are saved on this computer"),
  workspaces: z.object({
    folder: z.string().describe("where this person's workspaces are kept"),
    from: z
      .enum(["environment", "settings", "default"])
      .describe("what names it: SNAGENTIC_WORKSPACES_DIR, the saved settings, or neither"),
    saved: z.string().nullable(),
  }),
  accelerators: z.object({
    saved: z.string().nullable().describe("holds accelerator packs, for every workspace"),
    packs: z.array(z.string()).readonly().describe("the packs found in it now"),
  }),
  data: z.string().nullable().describe("where the clients' own data templates are"),
  licences: z
    .array(
      z.object({ url: z.string(), pack: z.string(), licences: z.array(z.string()).readonly() }),
    )
    .readonly()
    .describe("the licences answered for each instance and accelerator"),
  done: z
    .array(z.object({ url: z.string(), pack: z.string(), steps: z.array(z.string()).readonly() }))
    .readonly()
    .describe("the steps of a set-up said to be done (accelerator checklist)"),
});

export async function settingsView(
  context: UseCaseContext,
): Promise<z.output<typeof SettingsView>> {
  const { store, probe } = context.settings;
  const { folders, licences, done } = await readSettings(store);
  const { accelerators } = folders;
  return {
    file: store.file,
    workspaces: { ...(await workspacesPlace(context)), saved: folders.workspaces },
    accelerators: {
      saved: accelerators,
      packs: accelerators === null ? [] : await probe.packsIn(accelerators),
    },
    data: folders.data,
    licences: Object.entries(licences).flatMap(([url, packs]) =>
      Object.entries(packs).map(([pack, ids]) => ({ url, pack, licences: ids })),
    ),
    done: Object.entries(done).flatMap(([url, packs]) =>
      Object.entries(packs).map(([pack, steps]) => ({ url, pack, steps })),
    ),
  };
}

const NAMED_BY = {
  environment: "named by SNAGENTIC_WORKSPACES_DIR",
  settings: "saved",
  default: "the default",
} as const;

export function renderSettings(output: z.output<typeof SettingsView>): string {
  const { workspaces, accelerators, data } = output;
  const packs = accelerators.packs.length === 0 ? "no accelerator" : accelerators.packs.join(", ");
  return [
    `settings in ${output.file}`,
    `  workspaces    ${workspaces.folder} (${NAMED_BY[workspaces.from]})`,
    `  accelerators  ${accelerators.saved === null ? "not saved" : `${accelerators.saved} (${packs})`}`,
    `  data          ${data ?? "not saved"}`,
    ...output.licences.map(
      (l) => `  licences      ${l.url} ${l.pack}: ${l.licences.join(", ") || "none"}`,
    ),
    ...output.done.map(
      (d) => `  done          ${d.url} ${d.pack}: ${d.steps.join(", ") || "nothing"}`,
    ),
  ].join("\n");
}

export const settingsShow = defineUseCase({
  help: {
    summary: "Show what this computer remembers for you",
    section: "Manage",
    group: HELP_GROUPS.settings,
    details:
      "Show the saved settings: the folder your workspaces are kept in, the folder that holds " +
      "accelerators, the folder with the clients' own data, and the licences you answered for " +
      "each instance. No password is ever among them: those are in the keychain.",
    effects: "Reads this computer only; does not call an instance.",
    examples: [["settings", "show"]],
  },
  group: "settings",
  name: "show",
  description:
    "Show the person's saved settings (ADR-0076): folders and the licences answered per instance. Local only.",
  input: z.object({}),
  output: SettingsView,
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  handle: (_input, context) => settingsView(context),
  render: renderSettings,
  exitCode: () => 0,
});
