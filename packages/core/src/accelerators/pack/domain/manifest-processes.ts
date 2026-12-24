import type { PackProcess } from "./manifest-types";

// A pack's processes, and the one a module names (ADR-0072): what a person reads the pack by.
// They say where a module belongs and decide nothing about an install. Pure.

const ID = /^[a-z0-9][a-z0-9_-]*$/;

// accelerator.yaml's `processes`: id to label, in the order to show them.
export function processesOf(value: unknown, say: (problem: string) => void): PackProcess[] {
  if (value === undefined || value === null) return [];
  if (typeof value !== "object" || Array.isArray(value)) {
    say("processes: a mapping of id to label, in the order to show them");
    return [];
  }
  return Object.entries(value).map(([id, named]) => {
    const label = typeof named === "string" ? named.trim() : "";
    if (label === "") say(`process ${id}: needs a label, the name a person reads`);
    if (!ID.test(id)) say(`process ${id}: lowercase letters, digits, - or _`);
    return { id, label };
  });
}

// module.yaml's `process`: one of the pack's.
export function processOf(
  value: unknown,
  processes: readonly PackProcess[],
  say: (problem: string) => void,
): { readonly process?: string } {
  const process = typeof value === "string" ? value.trim() : "";
  if (process === "") return {};
  if (!processes.some((p) => p.id === process)) {
    const listed = processes.map((p) => p.id).join(", ");
    say(
      `process ${process} is not one of the pack's processes${listed === "" ? "" : ` (${listed})`}`,
    );
  }
  return { process };
}
