import {
  type DoneAnswer,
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
  instance: z.string().optional().describe("the instance the licences or the steps are for"),
  pack: z.string().optional().describe("the accelerator the licences or the steps are for"),
  licences: z
    .array(z.string())
    .optional()
    .describe("the client's licences on that instance, of those the accelerator names"),
  done: z
    .array(z.string())
    .optional()
    .describe("every step of its accelerator checklist that is done, by id; the others are not"),
});

// What is answered for an instance, whatever a workspace calls it: it is kept by its address.
async function answersOf(
  input: z.output<typeof Input>,
  context: UseCaseContext,
): Promise<{ readonly licences?: LicenceAnswer; readonly done?: DoneAnswer }> {
  const { instance, pack, licences, done } = input;
  const given = licences !== undefined || done !== undefined;
  if (instance === undefined && pack === undefined && !given) return {};
  if (instance === undefined || pack === undefined || !given) {
    throw new InvalidInputError(
      "licences and done steps are saved with their --instance and their --pack",
    );
  }
  const root = await workspaceRoot(context);
  const { url } = await getInstance(root, InstanceName.parse(instance), context.profiles);
  return {
    ...(licences === undefined ? {} : { licences: { url, pack, licences } }),
    ...(done === undefined ? {} : { done: { url, pack, done } }),
  };
}

export const settingsSave = defineUseCase({
  help: {
    summary: "Save folders and licences for next time",
    section: "Manage",
    group: HELP_GROUPS.settings,
    details:
      "Save where you keep things and what you answered, on this computer: the folder your " +
      "workspaces are kept in, the folder that holds accelerators, the folder with the clients' " +
      "own data, a client's licences on an instance, and the steps of its set-up that are done. " +
      "What is not named stays as it is.",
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
    "data folders, the licences of an instance and the steps of its set-up that are done " +
    "(ADR-0081). Never a password.",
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
      ...(await answersOf(input, context)),
    });
    return settingsView(context);
  },
  render: renderSettings,
  exitCode: () => 0,
});
