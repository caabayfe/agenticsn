import type { Manifest } from "../../pack/domain/manifest-types";
import { DataSourceRequiredError } from "./errors";

// Whether a selection has data whose source --data or --demo chooses: data templates, the
// settings a client's settings.csv names, a demo module, demo settings, or a store application's
// own demo data. A selection with none installs with neither flag. Pure.
export function needsDataSource(manifest: Manifest, selected: readonly string[]): boolean {
  return manifest.capabilities
    .filter((c) => selected.includes(c.id))
    .some(
      (c) =>
        c.data.length > 0 ||
        (c.settings?.length ?? 0) > 0 ||
        c.demo === true ||
        Object.keys(c.demoSettings ?? {}).length > 0 ||
        c.components.some((r) => r.demoData === true),
    );
}

// Refuses an install that names no data source for a selection that has data.
export function requireDataSource(
  manifest: Manifest,
  selected: readonly string[],
  source: "demo" | "directory" | "none",
): void {
  if (source === "none" && needsDataSource(manifest, selected)) {
    throw new DataSourceRequiredError();
  }
}
