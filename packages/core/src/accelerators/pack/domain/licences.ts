import type { Capability, Manifest } from "./manifest-types";

// The client's licences, stated with --licences: the install keeps the modules they cover (ADR-0059). A licensed component names its
// licence, or is named by its own id; a free one never filters. Pure.

interface LicenceChoice {
  // The selected modules the plan keeps, dependencies first.
  readonly kept: readonly string[];
  readonly leftOut: readonly { readonly id: string; readonly reason: string }[];
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
}

// The licences a module's components need.
export const licencesOf = (module: Capability): string[] => [
  ...new Set(
    module.components.filter((c) => c.entitlement === "licensed").map((c) => c.licence ?? c.id),
  ),
];

// Every licence the pack's modules need: the pack's own in the order it lists them, then the
// licensed components that name none, by id.
export function packLicences(manifest: Manifest): string[] {
  const listed = Object.keys(manifest.licences);
  const others = manifest.capabilities.flatMap(licencesOf).filter((l) => !listed.includes(l));
  return [...listed, ...[...new Set(others)].sort()];
}

// The licences stated with every one they include, through the ones between them (ADR-0089).
export function withIncluded(manifest: Manifest, stated: readonly string[]): ReadonlySet<string> {
  const held = new Set<string>();
  const add = (licence: string): void => {
    if (held.has(licence)) return;
    held.add(licence);
    for (const included of manifest.licenceIncludes[licence] ?? []) add(included);
  };
  for (const licence of stated) add(licence);
  return held;
}

// A licence as a person reads it.
export interface PackLicence {
  readonly id: string;
  // The subscription it stands for, or its id where the pack does not say.
  readonly label: string;
  // Every licence it includes, in the order the status lists them; absent when it includes none.
  readonly includes?: readonly string[];
}

export function packLicence(manifest: Manifest, id: string): PackLicence {
  const held = withIncluded(manifest, [id]);
  const includes = packLicences(manifest).filter((l) => l !== id && held.has(l));
  return {
    id,
    label: manifest.licences[id] ?? id,
    ...(includes.length === 0 ? {} : { includes }),
  };
}

// The licences a module needs to be installed: its own and those of every module it depends
// on, in the order of packLicences.
export function licencesNeeded(manifest: Manifest, id: string): string[] {
  const needed = new Set<string>();
  const seen = new Set<string>();
  const visit = (module: string): void => {
    if (seen.has(module)) return;
    seen.add(module);
    const found = manifest.capabilities.find((c) => c.id === module);
    for (const licence of licencesOf(found ?? EMPTY)) needed.add(licence);
    for (const dependency of found?.dependsOn ?? []) visit(dependency);
  };
  visit(id);
  return packLicences(manifest).filter((l) => needed.has(l));
}

const named = (manifest: Manifest, licence: string) =>
  manifest.licences[licence] ? `${licence} (${manifest.licences[licence]})` : licence;

// What the stated licences may name: the pack's licences, and the licensed components of its modules.
function unknownLicences(manifest: Manifest, stated: readonly string[]): string[] {
  const known = new Set([
    ...Object.keys(manifest.licences),
    ...manifest.capabilities.flatMap(licencesOf),
  ]);
  const list = Object.keys(manifest.licences).sort().join(", ");
  return stated
    .filter((l) => !known.has(l))
    .map(
      (l) =>
        `--licences names ${l}, which is no licence of the pack${list === "" ? "" : ` (${list})`} nor a licensed component of its modules`,
    );
}

export function licenceChoice(input: {
  readonly manifest: Manifest;
  // Selected modules, dependencies first.
  readonly selected: readonly string[];
  readonly stated?: readonly string[] | undefined;
}): LicenceChoice {
  const { manifest, selected, stated } = input;
  const moduleOf = (id: string) => manifest.capabilities.find((c) => c.id === id);
  if (stated === undefined) {
    const needed = [...new Set(selected.flatMap((id) => licencesOf(moduleOf(id) ?? EMPTY)))].sort();
    const warnings =
      needed.length === 0
        ? []
        : [
            `the selected modules need these licences: ${needed.map((l) => named(manifest, l)).join(", ")}; state the client's with --licences to install only what they cover`,
          ];
    return { kept: selected, leftOut: [], problems: [], warnings };
  }
  const held = withIncluded(manifest, stated);
  const leftOut: { id: string; reason: string }[] = [];
  for (const id of selected) {
    const module = moduleOf(id) ?? EMPTY;
    const missing = licencesOf(module).filter((l) => !held.has(l));
    const upstream = module.dependsOn.filter((d) => leftOut.some((m) => m.id === d));
    if (missing.length > 0) {
      const which = missing.map((l) => named(manifest, l)).join(", ");
      leftOut.push({ id, reason: `needs the licence ${which}, which --licences does not state` });
    } else if (upstream.length > 0) {
      leftOut.push({
        id,
        reason: `depends on ${upstream.join(", ")}, which the stated licences leave out`,
      });
    }
  }
  const kept = selected.filter((id) => !leftOut.some((m) => m.id === id));
  return { kept, leftOut, problems: unknownLicences(manifest, stated), warnings: [] };
}

const EMPTY: Capability = {
  id: "",
  label: "",
  dependsOn: [],
  components: [],
  data: [],
  fields: [],
};
