import { canonicalJson } from "./canonical-json";
import { sha256Hex } from "./sha256";
import { olderThan } from "./version-order";

// Bringing store applications to their latest version (ADR-0088). Pure.

export interface InstalledStoreApp {
  readonly sysId: string;
  readonly scope: string;
  readonly name: string;
  readonly version: string;
  // The store's version; empty when the store names none.
  readonly latest: string;
}

// An installed application with a newer version in the store.
export interface AppUpdate {
  readonly sysId: string;
  readonly scope: string;
  readonly name: string;
  readonly from: string;
  readonly to: string;
}

const majorOf = (version: string) => version.split(".")[0] ?? "";

// Across a major version, where ServiceNow makes the larger changes.
export const isMajor = (update: Pick<AppUpdate, "from" | "to">): boolean =>
  majorOf(update.from) !== majorOf(update.to);

// The updates waiting: major versions first, for the person who reads the list; then by scope.
export const updatesOf = (apps: readonly InstalledStoreApp[]): AppUpdate[] =>
  apps
    .filter((a) => olderThan(a.version, a.latest))
    .map(({ sysId, scope, name, version, latest }) => ({
      sysId,
      scope,
      name,
      from: version,
      to: latest,
    }))
    .sort((a, b) => Number(isMajor(b)) - Number(isMajor(a)) || (a.scope < b.scope ? -1 : 1));

// From this version Setup Hub Common has a job that installs licensed applications (ADR-0088).
const OWN_INSTALLS = { scope: "sn_ia_common", since: "7.0.2" };

// What a person should know before they approve updates that let ServiceNow install by itself.
export const ownInstallsWarnings = (updates: readonly AppUpdate[]): string[] =>
  updates
    .filter((u) => u.scope === OWN_INSTALLS.scope)
    .filter((u) => olderThan(u.from, OWN_INSTALLS.since) && !olderThan(u.to, OWN_INSTALLS.since))
    .map(
      (u) =>
        `Setup Hub Common ${u.to} starts a job of ServiceNow's own, *Zero Touch Install Entitled Resources*: every 6 hours, on instances that are not production, it installs applications the licence includes. No plan lists them. If the client does not want that, an administrator deactivates the job after the update`,
    );

// What a person approves: these applications, to these versions, on this instance.
export const updatesPlanId = (instance: string, updates: readonly AppUpdate[]): string =>
  sha256Hex(
    canonicalJson({ instance, updates: updates.map((u) => `${u.scope} ${u.to}`).sort() }),
  ).slice(0, 16);
