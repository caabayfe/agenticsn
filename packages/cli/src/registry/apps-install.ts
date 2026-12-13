import { ConfirmationRequiredError, installStoreApp } from "@snagentic/core";
import { z } from "zod";
import { connectForWrite } from "./connect";
import { defineUseCase } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";

// Store applications through the platform's installer (spec 011, I3; ADR-0038, section 4). CLI
// only: the MCP budget is full, and accelerator install calls it as one of its steps.
export const appsInstall = defineUseCase({
  help: {
    summary: "Install a store application on development",
    section: "Additional workflows",
    group: HELP_GROUPS.apps,
    details:
      "Install an available store application at the selected version, or the latest offered " +
      "version. An older installed version is upgraded only with --upgrade. Optional " +
      "--demo-data loads data that snagentic cannot remove.",
    effects:
      "With --confirm, installs the application and optional demo data on the development instance.",
    examples: [["apps", "install", "dev", "sn_ztsd", "--confirm"]],
  },
  group: "apps",
  name: "install",
  description:
    "Install a store application the instance's store offers on a development instance, with " +
    "ServiceNow's CI/CD API, and follow it to the end: the version named, or the store's latest. " +
    "With --demo-data it also loads the application's own demo data. An older installed " +
    "version is refused unless --upgrade, which installs the version over it (ADR-0070). " +
    "Never retried. Cannot be undone by snagentic.",
  input: z.object({
    instance: z.string(),
    scope: z.string().describe("the application's scope, such as sn_ztsd"),
    version: z
      .string()
      .optional()
      .describe("the version to install; the store's latest when absent"),
    demoData: z
      .boolean()
      .default(false)
      .describe("also load the application's demo data, which snagentic cannot remove"),
    upgrade: z
      .boolean()
      .default(false)
      .describe("replace an older installed version with this one (ADR-0070)"),
    confirm: z.boolean().default(false).describe("confirm that this changes the instance"),
  }),
  output: z.object({
    instance: z.string(),
    scope: z.string(),
    name: z.string(),
    version: z.string(),
    state: z.enum(["installed", "upgraded", "already-installed"]),
    previous: z.string().nullable().describe("the version an upgrade replaced"),
    progressId: z.string().nullable(),
    seconds: z.number(),
  }),
  flags: { readOnly: false, destructive: true, requiresDevelopmentInstance: true },
  mcp: false,
  arguments: ["instance", "scope"],
  async handle(input, context, run) {
    if (!input.confirm) {
      throw new ConfirmationRequiredError(`installing ${input.scope}`);
    }
    const { name, pager, reader } = await connectForWrite(context, input.instance, run.signal);
    const deps = { pager, installer: reader.apps, sleep: context.sleep, now: context.clock };
    const outcome = await installStoreApp(
      deps,
      name,
      input.scope,
      { version: input.version ?? null, demoData: input.demoData, upgrade: input.upgrade },
      run.signal,
      (progress) =>
        run.progress({
          message: `installing ${input.scope}: ${progress.status}`,
          completed: progress.percent,
          total: 100,
        }),
    );
    const where = { instance: name, scope: input.scope };
    if (outcome.state === "already-installed") {
      return { ...where, ...outcome, previous: null, progressId: null, seconds: 0 };
    }
    if (outcome.state === "upgraded") {
      const { from, ...rest } = outcome;
      return { ...where, ...rest, previous: from };
    }
    return { ...where, ...outcome, previous: null };
  },
  render(output) {
    if (output.state === "already-installed") {
      return `${output.scope} (${output.name}) ${output.version} is already installed on ${output.instance}; nothing was changed`;
    }
    const done =
      output.state === "upgraded"
        ? `upgraded ${output.scope} (${output.name}) from ${output.previous} to ${output.version}`
        : `installed ${output.scope} (${output.name}) ${output.version}`;
    return [
      `${done} on ${output.instance} in ${output.seconds} s (progress ${output.progressId})`,
      `next: snagentic pull ${output.instance}  (brings in what the application installed)`,
    ].join("\n");
  },
  exitCode: () => 0,
});
