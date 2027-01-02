import {
  type AuthoringWorkspace,
  applyDevelopmentSettings,
  changedRecords,
  completeUpdateSets,
  DEMO_SETTINGS_SET,
  DEVELOPMENT_SETTINGS_SET,
  findExisting,
  type InstanceReader,
  installedStoreApps,
  installSettings,
  installSettingWriter,
  type LayoutReader,
  openUpdateSets,
  readColumnLists,
  readLayouts,
  readProgress,
  readSections,
  storeOffers,
  type TransformTarget,
  versionRehearsal,
} from "@snagentic/core";
import type { connectForWrite } from "./connect";
import { affectedCounter } from "./platform-actions";
import type { RunControl, UseCaseContext } from "./use-case";

// The install steps that read or write the instance directly, through the open connection.
export type Connection = Awaited<ReturnType<typeof connectForWrite>>;

export function connectedSteps(
  connection: Connection,
  workspace: AuthoringWorkspace,
  now: () => Date,
) {
  const { pager, reader, profile } = connection;
  return {
    completeUpdateSets: (sets: readonly { readonly sysId: string }[], signal: AbortSignal) =>
      completeUpdateSets(
        reader.writer,
        sets.map((s) => s.sysId),
        signal,
      ),
    developmentSettings: (
      values: Readonly<Record<string, string>>,
      signal: AbortSignal,
      purpose: "tests" | "demo",
    ) =>
      applyDevelopmentSettings(
        { reader, writer: reader.writer, signal },
        profile.auth.username,
        values,
        purpose === "demo" ? DEMO_SETTINGS_SET : DEVELOPMENT_SETTINGS_SET,
      ),
    writeSetting: installSettingWriter({ reader, writer: reader.writer }, profile.auth.username),
    changedThere: (records: readonly TransformTarget[], signal: AbortSignal) =>
      changedRecords({ reader, workspace, signal }, String(profile.name), records),
    // Plugin activations and store installs share the CI/CD progress resource.
    progress: (progressId: string, signal: AbortSignal) =>
      readProgress(
        { pager, now, progress: (id, s) => reader.plugins.progress(id, s) },
        progressId,
        signal,
      ),
    ...layoutReader(reader),
  };
}

// The forms and lists the modules add to, read live (ADR-0042).
const layoutReader = (reader: InstanceReader): LayoutReader => ({
  layouts: (facts, signal) => readLayouts(reader, facts, signal),
  sections: (facts, signal) => readSections(reader, facts, signal),
  columnLists: (targets, signal) => readColumnLists(reader, targets, signal),
});

// What the plan reads live on the instance: update sets in progress (ADR-0018), the store's
// offer for the pack's applications (spec 011, I3), the settings the modules name (ADR-0064) and
// the records the client's rows name (ADR-0087); and, from a build of the version beside the
// workspace, what it changes there (ADR-0095).
export function liveFacts(
  connection: Connection,
  context: UseCaseContext,
  run: Pick<RunControl, "progress">,
) {
  const { reader, pager, root, profile } = connection;
  const { authoring, decodeCapture, clock: now } = context;
  return {
    rehearsal: versionRehearsal({
      root,
      instance: String(profile.name),
      copies: context.packWorkspace(root, profile.name),
      authoring,
      reader,
      decodeCapture,
      started: () =>
        run.progress({ message: "building this version to see what it adds, changes and deletes" }),
    }),
    updateSets: {
      open: (signal: AbortSignal) => openUpdateSets({ pager, statistics: reader, now }, signal),
    },
    catalog: {
      available: (scopes: readonly string[], signal: AbortSignal) =>
        storeOffers(pager, scopes, signal),
      installed: (signal: AbortSignal) => installedStoreApps(pager, signal),
    },
    settings: installSettings(reader),
    affected: affectedCounter(pager),
    layouts: layoutReader(reader),
    existing: {
      find: (table: string, field: string, values: readonly string[], signal: AbortSignal) =>
        findExisting(pager, table, field, values, signal),
    },
  };
}
