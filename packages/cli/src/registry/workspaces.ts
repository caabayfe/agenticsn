import {
  type FoundWorkspace,
  findWorkspaces,
  INSTANCE_KINDS,
  type InstanceProfile,
  instanceProgress,
  listInstances,
  SnagenticError,
} from "@snagentic/core";
import { z } from "zod";
import { workspacesFolder } from "./init";
import { defineUseCase, type UseCaseContext } from "./use-case";
import { workspaceIfAny } from "./workspace-root";

const Instance = z.object({
  name: z.string(),
  url: z.string(),
  kind: z.enum(INSTANCE_KINDS),
  username: z.string(),
  clientId: z
    .string()
    .nullable()
    .describe("its OAuth client; null when it signs in with a password"),
  phase: z.enum(["never-pulled", "interrupted", "not-integrated", "integrated"]),
  ready: z
    .boolean()
    .describe(
      "connected: a first read finished and is in the workspace; when false, onboard with the same answers continues",
    ),
  lastPull: z.string().nullable(),
  minutesSinceLastPull: z.number().nullable(),
});
type Instance = z.output<typeof Instance>;

const Workspace = z.object({
  path: z.string(),
  problem: z.string().nullable().describe("why this snagentic cannot work in it; null when it can"),
  instances: z.array(Instance),
});
type Workspace = z.output<typeof Workspace>;

async function instanceIn(
  root: string,
  profile: InstanceProfile,
  context: UseCaseContext,
): Promise<Instance> {
  // The pull state and git's refs only: the list never calls an instance or a git remote, and
  // reads no file of a mirror, so it is as quick with large workspaces as with small ones.
  const progress = await instanceProgress(root, profile.name, {
    state: context.syncState(root, profile.name),
    inspector: context.inspector,
    now: context.clock,
  });
  return {
    name: profile.name,
    url: profile.url,
    kind: profile.kind,
    username: profile.auth.username,
    clientId: profile.auth.method === "basic" ? null : profile.auth.clientId,
    phase: progress.phase,
    ready: progress.connected,
    lastPull: progress.lastPull,
    minutesSinceLastPull: progress.minutesSinceLastPull,
  };
}

// One that cannot be read is listed with the reason: the others are still shown.
async function described(found: FoundWorkspace, context: UseCaseContext): Promise<Workspace> {
  if (found.problem !== null) {
    return { path: found.root, problem: found.problem, instances: [] };
  }
  try {
    const instances: Instance[] = [];
    for (const profile of await listInstances(found.root, context.profiles)) {
      instances.push(await instanceIn(found.root, profile, context));
    }
    return { path: found.root, problem: null, instances };
  } catch (error) {
    if (error instanceof SnagenticError) {
      return { path: found.root, problem: error.message, instances: [] };
    }
    throw error;
  }
}

function where(instance: Instance): string {
  if (instance.ready) return `connected, last read ${instance.lastPull ?? "unknown"} UTC`;
  if (instance.phase === "not-integrated") return "read, not in the workspace yet";
  if (instance.phase === "never-pulled") return "not read yet";
  return instance.lastPull === null
    ? "its first read stopped part way"
    : "a full read stopped part way";
}

function continueWith(instance: Instance, path: string): string {
  const kind = instance.kind === "development" ? "" : ` --kind ${instance.kind}`;
  const client = instance.clientId === null ? "" : ` --client-id ${instance.clientId}`;
  return `snagentic onboard ${instance.name} --url ${instance.url} --username ${instance.username}${client}${kind} --path ${path}`;
}

function workspaceLines(workspace: Workspace): string[] {
  if (workspace.problem !== null) return [workspace.path, `  cannot be used: ${workspace.problem}`];
  if (workspace.instances.length === 0) return [workspace.path, "  no instance yet"];
  return [
    workspace.path,
    ...workspace.instances.flatMap((instance) => [
      `  ${instance.name}  ${instance.kind}  ${instance.username}  ${instance.url}`,
      `      ${where(instance)}`,
      ...(instance.ready ? [] : [`      continue with: ${continueWith(instance, workspace.path)}`]),
    ]),
  ];
}

export const workspaces = defineUseCase({
  help: {
    summary: "List your workspaces and their instances",
    section: "Manage",
    details:
      "List every workspace kept in your workspaces folder (~/snagentic, unless snagentic " +
      "settings save or SNAGENTIC_WORKSPACES_DIR names another), with its instances and where each one is: connected, " +
      "or what is left of connecting it. Run in a workspace kept elsewhere, it lists that one too.",
    effects: "Reads workspace files and local git; does not call an instance.",
    examples: [["workspaces"]],
  },
  name: "workspaces",
  description:
    "List this person's workspaces with their instances and whether each is connected. Local only.",
  input: z.object({}),
  output: z.object({
    folder: z.string().describe("where this person's workspaces are kept"),
    workspaces: z.array(Workspace),
  }),
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  async handle(_input, context) {
    const folder = await workspacesFolder(context);
    // The workspace the command is in; one it cannot read is not added, and is not an error.
    const here = await workspaceIfAny(context).catch(() => null);
    const listed: Workspace[] = [];
    for (const found of await findWorkspaces(folder, context.workspaces, here)) {
      listed.push(await described(found, context));
    }
    return { folder, workspaces: listed };
  },
  render(output) {
    if (output.workspaces.length === 0) {
      return (
        `no workspace in ${output.folder} yet; connect an instance with: ` +
        "snagentic onboard <name> --url <url> --username <user>"
      );
    }
    return [`workspaces in ${output.folder}`, ...output.workspaces.flatMap(workspaceLines)].join(
      "\n",
    );
  },
  exitCode: () => 0,
});
