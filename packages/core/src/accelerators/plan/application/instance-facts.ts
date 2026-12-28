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

// What the store offers for the selected modules' applications, asked only when one needs any,
// whether the install may upgrade one (on a development instance only, ADR-0070), and the release.
export async function instanceFacts(
  deps: InstallPlanDependencies,
  manifest: Manifest,
  chosen: readonly string[],
  query: InstallQuery,
): Promise<StoreFacts> {
  const scopes = manifest.capabilities
    .filter((c) => chosen.includes(c.id))
    .flatMap((c) => c.components.filter((r) => r.kind === "app").map((r) => r.id));
  const unique = [...new Set(scopes)];
  const available = unique.length === 0 ? [] : await deps.catalog.available(unique, query.signal);
  return {
    available,
    upgrades: query.instance.kind === "development",
    family: await instanceRelease(deps, manifest, query.signal),
  };
}
