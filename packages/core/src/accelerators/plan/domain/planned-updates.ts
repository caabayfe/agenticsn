import { type AppUpdate, isMajor } from "../../../kernel/app-updates";
import type { ComponentAction } from "./component-actions";
import { table } from "./markdown-table";

// The store applications an install brings to their latest version before anything else (ADR-0088).
// Pure.

export const UPDATE_STEP = "update the store applications";

// The application and the version a person approved.
export const updateKey = (u: Pick<AppUpdate, "scope" | "to">) => `${u.scope} ${u.to}`;

// Every update waiting; with --keep-apps, only those a module needs.
export function plannedUpdates(
  waiting: readonly AppUpdate[],
  components: readonly { readonly id: string; readonly action: ComponentAction }[],
  keepApps: boolean,
): { readonly updates?: readonly AppUpdate[]; readonly keepApps?: true } {
  const needed = new Set(components.filter((c) => c.action === "upgrade").map((c) => c.id));
  const updates = keepApps ? waiting.filter((u) => needed.has(u.scope)) : waiting;
  return {
    ...(updates.length === 0 ? {} : { updates }),
    ...(keepApps ? { keepApps: true } : {}),
  };
}

const rows = (updates: readonly AppUpdate[]) =>
  table(
    ["Application", "Name", "From", "To", "Major version"],
    updates.map((u) => [`\`${u.scope}\``, u.name, u.from, u.to, isMajor(u) ? "**yes**" : ""]),
  );

export function updatesSection(updates: readonly AppUpdate[] = []): string[] {
  if (updates.length === 0) return [];
  const majors = updates.filter(isMajor).length;
  return [
    `**Store applications updated first (${updates.length}, ${majors} across a major version).** One ServiceNow batch install brings them to the store's latest version, without demo data, before anything else is changed (ADR-0088). Read the release notes of the major versions in Application Manager before approving: an update can change what people see. ServiceNow can roll the whole batch back for some days, not one application of it.`,
    "",
    ...rows(updates),
    "",
  ];
}

// In the report: the versions this install was tested on, for test and production to take.
export function updatedSection(updates: readonly AppUpdate[] = []): string[] {
  if (updates.length === 0) return [];
  return [
    "",
    "**Store application versions.** Bring test and production to these versions, not to the latest of another day. The step above names any the instance refused.",
    "",
    ...rows(updates),
  ];
}
