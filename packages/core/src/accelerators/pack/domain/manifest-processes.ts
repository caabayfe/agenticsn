import { type Fields, fieldsOf, trimmedText } from "../../../kernel/untyped";
import type { Capability, PackProcess } from "./manifest-types";

// A pack's processes, and the one a module names (ADR-0072): what a person reads the pack by and
// what they choose an install by (ADR-0084). Pure.

const ID = /^[a-z0-9][a-z0-9_-]*$/;
const KEYS: readonly string[] = ["label", "when", "follows", "notReady"];

// The long form of a process: { label, when, follows }.
function described(fields: Fields, say: (problem: string) => void): Omit<PackProcess, "id"> {
  for (const key of Object.keys(fields)) {
    if (!KEYS.includes(key)) say(`${key} is not one of ${KEYS.join(", ")}`);
  }
  const { when, follows, notReady } = fields;
  if (when !== undefined && trimmedText(when) === "") say("when is one line of text");
  if (follows !== undefined && typeof follows !== "boolean") say("follows is true or false");
  if (notReady !== undefined && trimmedText(notReady) === "") {
    say("notReady is one line saying why");
  }
  return {
    label: trimmedText(fields["label"]),
    ...(trimmedText(when) === "" ? {} : { when: trimmedText(when) }),
    ...(follows === true ? { follows } : {}),
    ...(trimmedText(notReady) === "" ? {} : { notReady: trimmedText(notReady) }),
  };
}

// accelerator.yaml's `processes`: id to label, or to its long form, in the order to show them.
export function processesOf(value: unknown, say: (problem: string) => void): PackProcess[] {
  if (value === undefined || value === null) return [];
  if (typeof value !== "object" || Array.isArray(value)) {
    say("processes: a mapping of id to label, in the order to show them");
    return [];
  }
  return Object.entries(value).map(([id, named]) => {
    const tell = (problem: string) => say(`process ${id}: ${problem}`);
    const fields = fieldsOf(named);
    const process = fields === null ? { label: trimmedText(named) } : described(fields, tell);
    if (process.label === "") tell("needs a label, the name a person reads");
    if (!ID.test(id)) tell("lowercase letters, digits, - or _");
    return { id, ...process };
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

// A module people pick must not bring one of a process that is not ready (ADR-0089). One of a
// process that follows waits for it instead.
export function readinessProblems(
  processes: readonly PackProcess[],
  capabilities: readonly Capability[],
): string[] {
  const unready = new Set(processes.filter((p) => p.notReady !== undefined).map((p) => p.id));
  const waits = new Set(processes.filter((p) => p.follows === true).map((p) => p.id));
  const home = new Map(capabilities.map((c) => [c.id, c.process ?? ""]));
  return capabilities
    .filter(({ process }) => process !== undefined && !unready.has(process) && !waits.has(process))
    .flatMap((c) =>
      c.dependsOn
        .filter((d) => unready.has(home.get(d) ?? ""))
        .map((d) => `module ${c.id}: needs ${d}, of process ${home.get(d)}, which is not ready`),
    );
}
