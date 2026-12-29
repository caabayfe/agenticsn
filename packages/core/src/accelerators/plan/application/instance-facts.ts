import type { InstalledStoreApp } from "../../../kernel/app-updates";
import type { StoreFacts } from "../../pack/application/check-pack";
import type { Manifest } from "../../pack/domain/manifest-types";
import { releaseFamily } from "../domain/release-family";
import type { InstallPlanDependencies, InstallQuery } from "./install-query";

// The property that names the platform build the instance runs.
const BUILD = "glide.war";

// The instance's release, read live and only when the pack says which ones it was tested on. The
// mirror cannot give it: it hides the property's value. Null when it cannot be told.
async function instanceRelease(
  deps: Pick<InstallPlanDependencies, "settings">,
  manifest: Manifest,
  signal: AbortSignal,
): Promise<string | null> {
  if (manifest.tested.length === 0 || deps.settings === undefined) return null;
  return releaseFamily((await deps.settings.property(BUILD, signal))?.value ?? "");
}

// What the store offers for the selected modules' applications, and every installed one with the
// store's version: asked only on a development instance, where the install may update them
// (ADR-0088).
async function storeFacts(
  deps: Pick<InstallPlanDependencies, "catalog">,
  scopes: readonly string[],
  query: InstallQuery,
): Promise<Pick<StoreFacts, "available"> & { readonly installed: readonly InstalledStoreApp[] }> {
  const offers = scopes.length === 0 ? [] : await deps.catalog.available(scopes, query.signal);
  if (query.instance.kind !== "development") return { available: offers, installed: [] };
  const installed = await deps.catalog.installed(query.signal);
  const there = new Map(installed.map((a) => [a.scope, a]));
  return {
    available: [
      ...offers.filter((o) => !there.has(o.scope)),
      ...scopes.flatMap((scope) => {
        const app = there.get(scope);
        if (app === undefined) return [];
        const { version, latest } = app;
        return [{ scope, version: latest || version, installed: version, blocked: false }];
      }),
    ],
    installed,
  };
}

// The store's part, and the instance's release.
export async function instanceFacts(
  deps: InstallPlanDependencies,
  manifest: Manifest,
  chosen: readonly string[],
  query: InstallQuery,
): Promise<StoreFacts & { readonly installed: readonly InstalledStoreApp[] }> {
  const scopes = manifest.capabilities
    .filter((c) => chosen.includes(c.id))
    .flatMap((c) => c.components.filter((r) => r.kind === "app").map((r) => r.id));
  return {
    ...(await storeFacts(deps, [...new Set(scopes)], query)),
    upgrades: query.instance.kind === "development",
    family: await instanceRelease(deps, manifest, query.signal),
  };
}
