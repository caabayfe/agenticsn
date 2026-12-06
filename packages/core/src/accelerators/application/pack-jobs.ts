import type { PlatformAction } from "../domain/manifest-types";
import type { PackSource } from "../ports";
import { listPacks, manifestOf } from "./check-pack";

// The kind a module declares for a job it runs (ADR-0066, jobs by risk); validate checks the
// job's script against it (governance's JobKind has the same shape).
export type DeclaredJob =
  | { readonly kind: "settings" }
  | { readonly kind: "data"; readonly table: string; readonly query: string };

type RunJob = Extract<PlatformAction, { type: "run-job" }>;

const declared = (action: RunJob): DeclaredJob =>
  action.kind === "settings"
    ? { kind: "settings" }
    : { kind: "data", table: action.affects?.table ?? "", query: action.affects?.query ?? "" };

// Every job the pack's modules run, by name, with its declared kind.
export async function packJobs(
  packs: PackSource,
  pack: string,
): Promise<ReadonlyMap<string, DeclaredJob>> {
  const manifest = await manifestOf(packs, pack);
  const jobs = new Map<string, DeclaredJob>();
  for (const module of manifest.capabilities) {
    for (const action of module.actions ?? []) {
      if (action.type === "run-job") jobs.set(action.job, declared(action));
    }
  }
  return jobs;
}

// The jobs of every pack this snagentic and the workspace know, for the gate. A name two packs
// share keeps the first pack's kind, in the packs' order (ids sorted).
export async function knownJobs(packs: PackSource): Promise<ReadonlyMap<string, DeclaredJob>> {
  const jobs = new Map<string, DeclaredJob>();
  for (const { id } of await listPacks(packs)) {
    for (const [name, kind] of await packJobs(packs, id)) {
      if (!jobs.has(name)) jobs.set(name, kind);
    }
  }
  return jobs;
}
