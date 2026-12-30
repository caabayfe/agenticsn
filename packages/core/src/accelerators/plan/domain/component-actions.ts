import { olderThan } from "../../../kernel/version-order";
import type { ComponentCheck } from "../../pack/domain/preflight";

// What the install does with one component, decided from its state on the instance (ADR-0038,
// spec 011). Pure.
export type ComponentAction =
  | "none"
  // An inactive plugin: activated through the platform's installer, waiting for it to finish.
  | "activate"
  // A store application the store offers: installed at the plan's version (spec 011, I3).
  | "install"
  // A store application older than a module needs: updated with the others, first (ADR-0088).
  | "upgrade"
  // Nothing snagentic may do: the plan cannot run until it is resolved on the instance.
  | "blocked";

interface ComponentDecision {
  readonly action: ComponentAction;
  readonly reason: string;
}

const blocked = (reason: string): ComponentDecision => ({ action: "blocked", reason });

// Too old, and not updated by the install: a plugin, an application the store cannot update, or
// one the store could update where the install may not (ADR-0088).
function tooOld(check: ComponentCheck): ComponentDecision {
  const { offered, minVersion } = check;
  const older = `${check.version} is older than ${minVersion}`;
  if (check.kind === "plugin") return blocked(`${older}: upgrade it on the instance`);
  if (offered === undefined) {
    return blocked(
      `${older}, and the store offers no version this instance may install: upgrade it on the instance`,
    );
  }
  if (minVersion !== null && olderThan(offered, minVersion)) {
    return blocked(
      `${older}, and the store offers only ${offered}: upgrade it on the instance once the store offers ${minVersion}`,
    );
  }
  return blocked(
    `${older}: the store offers ${offered}, but the install upgrades only on a development instance; upgrade it on the instance`,
  );
}

export function actionOf(check: ComponentCheck): ComponentDecision {
  switch (check.state) {
    case "active":
      return { action: "none", reason: `active, ${check.version ?? ""}` };
    case "too-old":
      return tooOld(check);
    case "upgradable":
      return {
        action: "upgrade",
        reason: `${check.version} is older than ${check.minVersion}: updated first, to ${check.upgradeTo ?? ""}`,
      };
    case "available":
      return {
        action: "install",
        reason: check.again
          ? `there but inactive, as an install that was cut leaves it: installed again by the install at ${check.version ?? ""}`
          : `in the store, not installed: installed by the install at ${check.version ?? ""}`,
      };
    case "missing":
      return blocked(
        check.entitlement === "licensed"
          ? "not on the instance: it needs an entitlement this instance lacks"
          : "not on the instance: the platform's installer cannot reach it",
      );
    case "inactive":
      return check.kind === "plugin"
        ? { action: "activate", reason: "installed, inactive: activated by the install" }
        : blocked(
            "inactive, and the store does not offer it to this instance: repair it in Application Manager",
          );
  }
}
