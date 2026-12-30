// What an install was asked for, kept in its journal so a stopped one continues without the
// person retyping it (ADR-0071). Only what the person chose: never a secret. Pure.

export interface InstallRequest {
  readonly processes?: readonly string[];
  readonly modules?: readonly string[];
  // Where the data comes from: the pack's demo set, a folder outside the workspace, or none.
  readonly source:
    | { readonly kind: "demo" | "none" }
    | { readonly kind: "directory"; readonly directory: string };
  readonly domain?: string;
  readonly licences?: readonly string[];
  // --keep-apps (ADR-0088).
  readonly keepApps?: boolean;
}

export function installRequestOf(asked: {
  readonly processes?: readonly string[] | undefined;
  readonly modules?: readonly string[] | undefined;
  readonly source: InstallRequest["source"];
  readonly domain?: string | undefined;
  readonly licences?: readonly string[] | undefined;
  readonly keepApps?: boolean | undefined;
}): InstallRequest {
  return {
    ...(asked.processes === undefined ? {} : { processes: [...asked.processes] }),
    ...(asked.modules === undefined ? {} : { modules: [...asked.modules] }),
    source:
      asked.source.kind === "directory"
        ? { kind: "directory", directory: asked.source.directory }
        : { kind: asked.source.kind },
    ...(asked.domain === undefined ? {} : { domain: asked.domain }),
    ...(asked.licences === undefined ? {} : { licences: [...asked.licences] }),
    ...(asked.keepApps === true ? { keepApps: true } : {}),
  };
}

// What a person lets the set-up do without asking again (ADR-0082).
export const INSTALL_LIMITS = ["plugins", "store-apps", "app-updates", "settings"] as const;
export type InstallLimit = (typeof INSTALL_LIMITS)[number];

// The limits of one set-up on one instance: kept with its journal and its report, never reused.
export interface AgreedLimits {
  readonly allow: readonly InstallLimit[];
  // Who set them, and when.
  readonly by: string;
  readonly at: string;
}
