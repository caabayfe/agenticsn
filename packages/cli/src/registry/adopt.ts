import {
  adopt as adoptRecords,
  InvalidRecordReferenceError,
  LOSS_DESCRIPTIONS,
  SdkUnavailableError,
} from "@snagentic/core";
import { z } from "zod";
import { connect } from "./connect";
import { defineUseCase } from "./use-case";

const SYS_ID = /([0-9a-f]{32})(?!.*[0-9a-f]{32})/;

// A record as an agent names it: a mirror path, table:sys_id, or a bare sys_id. The class comes
// from the instance.
function targetOf(reference: string) {
  const sysId = SYS_ID.exec(reference)?.[1];
  if (sysId === undefined) throw new InvalidRecordReferenceError(reference);
  return { table: "", sysId };
}

export const adopt = defineUseCase({
  help: {
    summary: "Bring records into editable Fluent source",
    section: "Develop",
    order: 2,
    details:
      "Convert existing development-instance records into Fluent and verify that the build " +
      "reproduces them before writing source. With --refresh, merge instance drift into " +
      "already adopted records. Commit the source and ledger.",
    effects:
      "Reads the development instance; writes local Fluent source and its ledger. Does not " +
      "write to the instance.",
    examples: [["adopt", "sys_script:0123456789abcdef0123456789abcdef", "--instance", "dev"]],
  },
  name: "adopt",
  description:
    "Bring records from a development instance into the workspace's Fluent source, to edit " +
    "them there (ADR-0031). The SDK converts each record; snagentic builds the result and " +
    "checks it would rebuild what the instance holds before writing anything. Writes " +
    "source/<scope>/ and its ledger; commit them. Name records by mirror path, table:sys_id or sys_id.",
  input: z.object({
    instance: z.string().describe("the development instance the records are read from"),
    records: z.array(z.string()).min(1).describe("mirror paths, table:sys_id, or sys_ids"),
    refresh: z
      .boolean()
      .default(false)
      .describe(
        "re-read adopted records changed on the instance, merged with local work as git merges",
      ),
  }),
  output: z.object({
    instance: z.string(),
    projects: z.array(z.object({ path: z.string(), created: z.boolean() })).readonly(),
    units: z
      .array(
        z.object({
          project: z.string(),
          updateName: z.string(),
          table: z.string(),
          losses: z.array(z.string()).readonly(),
          sets: z
            .array(z.string())
            .readonly()
            .describe("what a load also sets, as table.field = value (the SDK's known losses)"),
        }),
      )
      .readonly(),
    files: z.array(z.string()).readonly(),
    unmanaged: z
      .array(z.string())
      .readonly()
      .describe("records the SDK cannot express: they stay on the instance, outside source"),
    conflicts: z
      .array(z.string())
      .readonly()
      .describe("files a refresh left with conflict markers: resolve them as any git conflict"),
    kept: z
      .array(z.string())
      .readonly()
      .describe(
        "redacted values a refresh left as source holds them: the instance's never enters source, and the next plan loads the source's (ADR-0063)",
      ),
  }),
  flags: { readOnly: false, destructive: false, requiresDevelopmentInstance: true },
  mcp: true,
  mcpProfiles: ["develop"],
  arguments: ["records"],
  async handle(input, context, run) {
    const records = input.records.map(targetOf);
    const connection = await connect(context, input.instance, run.signal);
    if (connection.reader.sdkAccess === undefined) throw new SdkUnavailableError(input.instance);
    const { workspace, toolchain } = context.authoring(connection.root);
    run.progress({ message: "converting the records with the ServiceNow SDK" });
    const result = await adoptRecords(
      {
        reader: connection.reader,
        workspace,
        toolchain,
        access: connection.reader.sdkAccess(run.signal),
        signal: run.signal,
        // Which fields hold secrets, as the last pull knew them (S2).
        catalog: await context.syncState(connection.root, connection.name).readCatalog(),
      },
      { instance: connection.name, records, refresh: input.refresh },
    );
    return { instance: connection.name, ...result };
  },
  render(output) {
    const losses = new Set(output.units.flatMap((u) => u.losses));
    return [
      ...output.projects.filter((p) => p.created).map((p) => `created ${p.path}`),
      ...output.units.map(
        (u) =>
          `adopted ${u.updateName}${u.sets.length > 0 ? `  (also sets: ${u.sets.join(", ")})` : ""}`,
      ),
      ...[...losses].map(
        (loss) =>
          `  ${loss}: ${Object.entries(LOSS_DESCRIPTIONS).find(([id]) => id === loss)?.[1] ?? ""}`,
      ),
      ...output.unmanaged.map(
        (r) => `not adopted: ${r} (the SDK cannot express it; it stays as it is)`,
      ),
      ...output.conflicts.map(
        (f) => `conflict: ${f} (local and instance edits overlap; resolve it)`,
      ),
      ...output.kept.map(
        (k) =>
          `kept as source holds it: ${k} (the instance's value stays out of source; the next plan loads source's, so write the instance's into source to keep it)`,
      ),
      `${output.files.length} source file(s) written; review and commit them with the ledger`,
    ].join("\n");
  },
  exitCode: () => 0,
});
