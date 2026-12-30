import { TableName } from "../../kernel/table-name";
import { olderThan } from "../../kernel/version-order";
import type { KeysetPager } from "../../sync/index";
import {
  StoreAppInstallFailedError,
  StoreAppInstallStateUnknownError,
  StoreAppNotOfferedError,
  StoreAppOutdatedError,
} from "../domain/errors";
import type { ActivationProgress, StoreAppBatches, StoreAppInstaller } from "../ports";
import {
  type ActivationLimits,
  DEFAULT_LIMITS,
  type FollowDependencies,
  follow,
  startOnce,
  type UnknownOutcome,
} from "./follow-progress";
import { runBatch } from "./update-store-apps";

export interface StoreInstallDependencies extends FollowDependencies {
  readonly pager: KeysetPager;
  readonly installer: StoreAppInstaller;
  readonly batches: StoreAppBatches;
}

// A store application the instance's store offers.
export interface StoreOffer {
  readonly scope: string;
  // The store's latest version.
  readonly version: string;
  // The store refuses to install it on this instance.
  readonly blocked: boolean;
}

export type StoreInstallOutcome =
  | { readonly state: "already-installed"; readonly name: string; readonly version: string }
  | {
      readonly state: "installed";
      readonly name: string;
      readonly version: string;
      readonly progressId: string;
      readonly seconds: number;
    };

const offersListing = (scopes: readonly string[], fields: readonly string[]) => ({
  table: TableName.parse("sys_remote_app"),
  fields: ["sys_id", ...fields],
  kind: "snapshot" as const,
  base: `scopeIN${scopes.join(",")}`,
});

// An offer with what an install needs of it: the store's id is also the installed application's.
interface FullOffer extends StoreOffer {
  readonly sysId: string;
  readonly name: string;
  // The scopes it depends on directly, as the store lists them: "scope:version,scope:version".
  readonly dependsOn: readonly string[];
}

async function readOffers(pager: KeysetPager, scopes: readonly string[], signal: AbortSignal) {
  const found = new Map<string, FullOffer>();
  if (scopes.length === 0) return found;
  const fields = ["scope", "name", "latest_version", "block_install", "dependencies"];
  const listing = offersListing(scopes, fields);
  for await (const row of pager.rows(listing, signal)) {
    const scope = row["scope"] ?? "";
    const dependencies = (row["dependencies"] ?? "").split(",");
    found.set(scope, {
      sysId: row["sys_id"] ?? "",
      scope,
      dependsOn: dependencies.map((d) => d.split(":")[0] ?? "").filter((d) => d !== ""),
      name: row["name"] ?? scope,
      version: row["latest_version"] ?? "",
      blocked: row["block_install"] === "true",
    });
  }
  return found;
}

// What the store offers for these scopes, read live: only the rows asked for, never the whole
// store (thousands of rows), in the order asked.
export async function storeOffers(
  pager: KeysetPager,
  scopes: readonly string[],
  signal: AbortSignal,
): Promise<StoreOffer[]> {
  const found = await readOffers(pager, scopes, signal);
  return scopes.flatMap((s) => {
    const offer = found.get(s);
    return offer === undefined
      ? []
      : [{ scope: offer.scope, version: offer.version, blocked: offer.blocked }];
  });
}

// The application as the instance holds it now (not the possibly stale inventory).
async function installed(pager: KeysetPager, scope: string, signal: AbortSignal) {
  const listing = {
    table: TableName.parse("sys_scope"),
    fields: ["sys_id", "scope", "name", "version", "active"],
    kind: "snapshot" as const,
    base: `scope=${scope}`,
  };
  for await (const row of pager.rows(listing, signal)) {
    if (row["scope"] !== scope) continue;
    return {
      name: row["name"] ?? scope,
      version: row["version"] ?? "",
      active: row["active"] !== "false",
    };
  }
  return null;
}

// What a server that stops during an install leaves of the applications this one depends on: there,
// but inactive (pdi15, 2026-12-29). Only what it depends on, directly or through another of them.
async function cutDependencies(pager: KeysetPager, wanted: FullOffer, signal: AbortSignal) {
  const listing = {
    table: TableName.parse("sys_scope"),
    fields: ["sys_id", "scope"],
    kind: "snapshot" as const,
    base: "sys_class_name=sys_store_app^active=false",
  };
  const inactive: string[] = [];
  for await (const row of pager.rows(listing, signal)) inactive.push(row["scope"] ?? "");
  const offers = await readOffers(pager, inactive, signal);
  const reached = new Map([[wanted.scope, wanted]]);
  // A Map visits what is added while it is read: this follows the dependencies to their end.
  for (const { dependsOn } of reached.values()) {
    for (const scope of dependsOn) {
      const offer = offers.get(scope);
      if (offer !== undefined && !reached.has(scope)) reached.set(scope, offer);
    }
  }
  return [...reached.values()].filter((o) => o !== wanted);
}

// Installs an application together with what a cut install left of it. Alone, ServiceNow refuses it:
// as a version already installed, or for an inactive dependency "not accessible at app store".
async function installAgain(
  deps: StoreInstallDependencies,
  wanted: FullOffer,
  cut: readonly FullOffer[],
  request: { readonly version: string; readonly demoData: boolean },
  signal: AbortSignal,
  report: (progress: ActivationProgress) => void,
): Promise<StoreInstallOutcome> {
  const { scope, name } = wanted;
  const label = `snagentic: install ${scope} again`;
  let packages = [{ ...wanted, ...request }, ...cut];
  let seconds = 0;
  // ServiceNow checks an application before it installs the others of its batch, so one that waits
  // for them is refused once: asked again for as long as a batch installs something (pdi15).
  while (true) {
    const round = await runBatch(deps, packages, label, signal, report);
    const { refused, progressId, updated } = round;
    seconds += round.seconds;
    if (refused.length === 0) {
      return { state: "installed", name, version: request.version, progressId, seconds };
    }
    if (updated === 0) {
      const reason = refused.map((r) => `${r.scope}: ${r.reason}`).join("; ");
      throw new StoreAppInstallFailedError(scope, progressId, reason);
    }
    packages = packages.filter((p) => refused.some((r) => r.scope === p.scope));
  }
}

// What to install: the version named (null: the store's latest), and whether with the
// application's own demo data (ADR-0048).
export interface StoreInstallRequest {
  readonly version: string | null;
  readonly demoData: boolean;
}

// Installs a store application through the CI/CD API and follows it to the end (spec 011, I3).
// Never retried; demo data only when the request asks for it. An older installed version is
// refused: updates go together (ADR-0088).
export async function installStoreApp(
  deps: StoreInstallDependencies,
  instance: string,
  scope: string,
  request: StoreInstallRequest,
  signal: AbortSignal,
  report: (progress: ActivationProgress) => void = () => {},
  limits: ActivationLimits = DEFAULT_LIMITS,
): Promise<StoreInstallOutcome> {
  const offer = (await readOffers(deps.pager, [scope], signal)).get(scope);
  const present = await installed(deps.pager, scope, signal);
  const wanted = request.version ?? offer?.version ?? "";
  if (present?.active === true) {
    if (wanted !== "" && olderThan(present.version, wanted)) {
      throw new StoreAppOutdatedError(instance, scope, present.version, wanted);
    }
    return { state: "already-installed", name: present.name, version: present.version };
  }
  if (offer === undefined || offer.blocked) throw new StoreAppNotOfferedError(instance, scope);
  const cut = await cutDependencies(deps.pager, offer, signal);
  if (present !== null || cut.length > 0) {
    const { demoData } = request;
    return installAgain(deps, offer, cut, { version: wanted, demoData }, signal, report);
  }
  const started = deps.now().getTime();
  const unknown: UnknownOutcome = (reason, progressId) =>
    new StoreAppInstallStateUnknownError(scope, reason, progressId);
  const first = await startOnce(
    () => deps.installer.install(scope, wanted, request.demoData, signal),
    unknown,
  );
  const final = await follow(deps, first, (id) => deps.installer.progress(id, signal), {
    limits,
    signal,
    report,
    unknown,
  });
  if (final.status !== "successful") {
    throw new StoreAppInstallFailedError(
      scope,
      final.progressId,
      final.error || final.message || final.status,
    );
  }
  const seconds = Math.round((deps.now().getTime() - started) / 1000);
  const { progressId } = final;
  return { state: "installed", name: offer.name, version: wanted, progressId, seconds };
}
