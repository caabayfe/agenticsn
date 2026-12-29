import { MCP_CONFIGS } from "@snagentic/agent-packs";
import {
  CHECK_STATUSES,
  type Check,
  checkAgentPack,
  checkFileWatcher,
  checkMcpConfigs,
  checkMirrorAttributes,
  checkRepositoryTuning,
  EXIT_CODES,
  getInstance,
  InstanceName,
  runDoctor,
  runInstanceChecks,
  summarizeChecks,
  trustedSecret,
  VERSION,
  WorkspaceNotFoundError,
} from "@snagentic/core";
import { z } from "zod";
import { defineUseCase, type RunControl, type UseCaseContext } from "./use-case";
import { workspaceRoot } from "./workspace-root";

const CheckSchema = z.object({
  name: z.string(),
  status: z.enum(CHECK_STATUSES),
  detail: z.string(),
  hint: z.string().nullable(),
});

async function instanceChecks(
  name: string,
  context: UseCaseContext,
  run: RunControl,
): Promise<Check[]> {
  const profile = await getInstance(
    await workspaceRoot(context),
    InstanceName.parse(name),
    context.profiles,
  );
  const credential = await context.credentials.read(profile);
  run.progress({ message: `checking ${profile.url}` });
  const reader = context.connections.open(profile, trustedSecret(profile, credential) ?? "");
  return runInstanceChecks(profile, credential, reader, run.signal);
}

// Checks of the workspace doctor runs in; none outside a workspace.
async function workspaceChecks(context: UseCaseContext): Promise<Check[]> {
  try {
    const root = await workspaceRoot(context);
    return [
      await checkAgentPack(context.workspaceFiles, root, VERSION),
      await checkMcpConfigs(context.workspaceFiles, root, MCP_CONFIGS, context.parseToml),
      await checkRepositoryTuning(context.workspaces, root),
      await checkFileWatcher(context.workspaces, root),
      await checkMirrorAttributes(context.workspaceFiles, root),
    ];
  } catch (error) {
    if (error instanceof WorkspaceNotFoundError) {
      return [];
    }
    throw error;
  }
}

function renderCheck(check: Check, width: number): string[] {
  const line = `${check.status.padEnd(11)} ${check.name.padEnd(width)}  ${check.detail}`;
  return check.status === "ok" || check.hint === null
    ? [line]
    : [line, `${" ".repeat(13)}hint: ${check.hint}`];
}

export const doctor = defineUseCase({
  help: {
    summary: "Diagnose workspace and connection problems",
    section: "Manage",
    details:
      "Check local prerequisites, git settings, search index, keychain, proxy and " +
      "certificates. With --instance, also check credentials, connection, roles and timestamp " +
      "handling.",
    effects:
      "Runs local checks and optional read-only instance checks; never writes to the instance.",
    examples: [["doctor"], ["doctor", "--instance", "dev"]],
  },
  name: "doctor",
  description:
    "Check that snagentic can work: git, OS keychain, search index and the proxy and extra " +
    "certificates in effect on this machine, the workspace clone's large-repository git " +
    "settings, the .gitattributes rule that checks the mirror out byte for byte, and, with " +
    "--instance, credentials, connection, roles and timestamp handling of an instance.",
  input: z.object({
    instance: z.string().optional().describe("also check this instance of the workspace"),
  }),
  output: z.object({ ok: z.boolean(), checks: z.array(CheckSchema).readonly() }),
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
  async handle(input, context, run) {
    const local = summarizeChecks([
      ...(await runDoctor(context.environmentProbes)).checks,
      ...(await workspaceChecks(context)),
    ]);
    if (input.instance === undefined) {
      return local;
    }
    return summarizeChecks([
      ...local.checks,
      ...(await instanceChecks(input.instance, context, run)),
    ]);
  },
  render(output) {
    const width = Math.max(...output.checks.map((check) => check.name.length), 0);
    const lines = output.checks.flatMap((check) => renderCheck(check, width));
    const failed = output.checks.filter((check) => check.status === "fail").length;
    const warned = output.checks.filter((check) => check.status === "warn").length;
    const warnings = warned === 0 ? "" : ` (${warned} warning${warned === 1 ? "" : "s"})`;
    lines.push(failed === 0 ? `doctor: ready${warnings}` : `doctor: ${failed} check(s) failed`);
    return lines.join("\n");
  },
  exitCode(output) {
    return output.ok ? 0 : EXIT_CODES.precondition;
  },
});
