import {
  getInstance,
  InstanceName,
  InvalidInputError,
  type LicenceAnswer,
  saveSettings,
} from "@snagentic/core";
import { z } from "zod";
import { resolvePath } from "./init";
import { renderSettings, SettingsView, settingsView } from "./settings-show";
import { defineUseCase, type UseCaseContext } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { workspaceRoot } from "./workspace-root";

const Input = z.object({
  workspaces: z
    .string()
    .optional()
    .describe("the folder your workspaces are kept in; empty goes back to ~/snagentic"),
  accelerators: z
    .string()
    .optional()
    .describe("the folder that holds accelerator packs, for every workspace; empty forgets it"),
  data: z
    .string()
    .optional()
    .describe("the folder with the clients' own data templates; empty forgets it"),
  instance: z.string().optional().describe("the instance the licences are for"),
  pack: z.string().optional().describe("the accelerator the licences are for"),
  licences: z
    .array(z.string())
    .optional()
    .describe("the client's licences on that instance, of those the accelerator names"),
});

// The licences belong to an instance, whatever a workspace calls it: they are kept by its address.
async function licencesOf(
  input: z.output<typeof Input>,
  context: UseCaseContext,
): Promise<{ readonly licences?: LicenceAnswer }> {
  const { instance, pack, licences } = input;
  if (instance === undefined && pack === undefined && licences === undefined) return {};
  if (instance === undefined || pack === undefined || licences === undefined) {
    throw new InvalidInputError("licences are saved with their --instance and their --pack");
  }
  const root = await workspaceRoot(context);
  const { url } = await getInstance(root, InstanceName.parse(instance), context.profiles);
  return { licences: { url, pack, licences } };
}

export const settingsSave = defineUseCase({
  help: {
    summary: "Save folders and licences for next time",
    section: "Manage",
    group: HELP_GROUPS.settings,
    details:
      "Save where you keep things and what you answered, on this computer: the folder your " +
      "workspaces are kept in, the folder that holds accelerators, the folder with the clients' " +
      "own data, and a client's licences on an instance. What is not named stays as it is.",
    effects: "Writes your settings file; does not call an instance and moves no file.",
    examples: [
      ["settings", "save", "--accelerators", "~/accelerators/packs"],
      ["settings", "save", "--instance", "dev", "--pack", "itsm", "--licences", "itsm-pro"],
    ],
  },
  group: "settings",
  name: "save",
  description:
    "Save the person's settings on this computer (ADR-0076): the workspaces, accelerators and " +
    "data folders, and the licences of an instance. Never a password.",
  input: Input,
  output: SettingsView,
  flags: {
    readOnly: false,
    destructive: false,
    requiresDevelopmentInstance: false,
    // It writes no workspace and no instance.
    lock: "none",
  },
  mcp: false,
  async handle(input, context) {
    const folder = (named: string | undefined) =>
      named === undefined || named.trim() === ""
        ? named?.trim()
        : resolvePath(named.trim(), context.host);
    await saveSettings(context.settings, {
      folders: {
        workspaces: folder(input.workspaces),
        accelerators: folder(input.accelerators),
        data: folder(input.data),
      },
      ...(await licencesOf(input, context)),
    });
    return settingsView(context);
  },
  render: renderSettings,
  exitCode: () => 0,
});
