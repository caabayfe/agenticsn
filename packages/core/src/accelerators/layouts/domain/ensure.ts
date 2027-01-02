import { sha256Hex } from "../../../kernel/sha256";
import { trimmedText } from "../../../kernel/untyped";
import { type FormFieldFact, formFieldFactOf } from "./ensure-form";

// Ensure rules (ADR-0042): a module states facts about layouts it does not own, found by table
// and view rather than by sys_id, so a plugin that replaces a layout (as KCS for Incident does on
// activation) or another module adding to it changes nothing for the module. Each fact resolved
// on the instance becomes Fluent in the module's build: the container restated by its keys and
// one entry per list the module adds. Pure: the instance's layouts come in as ListState.

export interface ListFact {
  readonly capability: string;
  readonly kind: "related_list";
  // The table, the view (its name; the default view is "Default view") and the related list
  // (a reference list "table.field" or a relationship "REL:<sys_id>").
  readonly table: string;
  readonly view: string;
  readonly list: string;
  readonly note: string;
  // The entry's sys_id when the module gave it one before (a list it added from its source, now
  // moved to ensure.yaml): kept, so nothing is deleted or created again. Otherwise derived.
  readonly id?: string;
}

// A fact of either kind: a related list on a layout, or a field on a form section.
export type EnsureFact = ListFact | FormFieldFact;

export const isListFact = (fact: EnsureFact): fact is ListFact => fact.kind === "related_list";
export const isFormFieldFact = (fact: EnsureFact): fact is FormFieldFact =>
  fact.kind === "form_field";

// A table's related lists for one view, as the instance holds them now.
export interface ListState {
  // The container (sys_ui_related_list) in the global domain, or null when there is none.
  readonly container: string | null;
  // The view's value on the container (the default view's is "Default view").
  readonly view: string;
  readonly entries: readonly {
    readonly sysId: string;
    readonly relatedList: string;
    readonly position: number;
  }[];
}

// missing: the module adds it; present: already true (someone else's entry); ours: the module's
// entry is there; absent: no list layout for that table and view on the instance.
export type FactStatus = "missing" | "present" | "ours" | "absent";

const SYS_ID = /^[0-9a-f]{32}$/;

// A related_list entry, or null with its problem named.
function listFactOf(
  capability: string,
  where: string,
  entry: Readonly<Record<string, unknown>>,
  problems: string[],
): ListFact | null {
  const fact = {
    capability,
    kind: "related_list" as const,
    table: trimmedText(entry["table"]),
    view: trimmedText(entry["view"]),
    list: trimmedText(entry["list"]),
    note: trimmedText(entry["note"]),
  };
  if (!fact.table || !fact.view || !fact.list || !fact.note) {
    problems.push(`${where} needs table, view, list and note`);
    return null;
  }
  const id = trimmedText(entry["id"]);
  if (id === "") return fact;
  if (!SYS_ID.test(id)) {
    problems.push(`${where} id must be a sys_id (32 hexadecimal characters)`);
    return null;
  }
  return { ...fact, id };
}

type FactParser = (
  capability: string,
  where: string,
  entry: Readonly<Record<string, unknown>>,
  problems: string[],
) => EnsureFact | null;

// A Map, so a kind such as "constructor" names no parser.
const PARSERS: ReadonlyMap<string, FactParser> = new Map<string, FactParser>([
  ["related_list", listFactOf],
  ["form_field", formFieldFactOf],
]);

// The facts in a module's ensure.yaml, naming every entry it cannot use.
export function ensureFactsOf(
  capability: string,
  path: string,
  document: unknown,
  problems: string[],
): EnsureFact[] {
  if (!Array.isArray(document)) {
    problems.push(`${path}: a list of { kind, table, view, list or field, note }`);
    return [];
  }
  return document.flatMap((item: unknown, index): EnsureFact[] => {
    const entry =
      item !== null && typeof item === "object" ? Object.fromEntries(Object.entries(item)) : {};
    const where = `${path}: entry ${index + 1}`;
    const parse = PARSERS.get(trimmedText(entry["kind"]));
    if (parse === undefined) {
      problems.push(
        trimmedText(entry["kind"]) === ""
          ? `${where} needs table, view, list and note`
          : `${where} kind can only be related_list or form_field`,
      );
      return [];
    }
    const fact = parse(capability, where, entry, problems);
    return fact === null ? [] : [fact];
  });
}

// The module's entry for a fact: the same sys_id wherever the pack is installed.
export const ensureEntryId = (pack: string, fact: ListFact): string =>
  fact.id ??
  sha256Hex(
    ["ensure", pack, fact.capability, fact.kind, fact.table, fact.view, fact.list].join("/"),
  ).slice(0, 32);

export function factStatus(fact: ListFact, state: ListState, ownId: string): FactStatus {
  if (state.container === null) return "absent";
  if (state.entries.some((e) => e.sysId === ownId)) return "ours";
  return state.entries.some((e) => e.relatedList === fact.list) ? "present" : "missing";
}

const quote = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

interface Entry {
  readonly id: string;
  readonly container: string;
  readonly list: string;
  readonly position: number;
}

// The entries the module's build makes: its own where they are, missing ones after the last list.
function entriesOf(pack: string, resolved: readonly { fact: ListFact; state: ListState }[]) {
  const next = new Map<string, number>();
  const entries: Entry[] = [];
  for (const { fact, state } of resolved) {
    const id = ensureEntryId(pack, fact);
    const status = factStatus(fact, state, id);
    if (state.container === null || (status !== "missing" && status !== "ours")) continue;
    const own = state.entries.find((e) => e.sysId === id);
    let position = own?.position;
    if (position === undefined) {
      const last =
        next.get(state.container) ?? Math.max(-1, ...state.entries.map((e) => e.position));
      position = last + 1;
      next.set(state.container, position);
    }
    entries.push({ id, container: state.container, list: fact.list, position });
  }
  return entries;
}

// The workspace file that holds a module's related lists.
export const ensureFilePath = (module: string): string =>
  `source/global/src/fluent/ensure-${module}.now.ts`;

// That file without the entries no fact names any more (`ids`: those the facts name); null when
// none is left, so the file goes.
export function withoutDropped(text: string, ids: ReadonlySet<string>): string | null {
  const [head = "", ...records] = text.split(/^(?=Record\(\{$)/m);
  const kept = records.filter((record) => {
    const id = /^ {4}\$id: '([0-9a-f]{32})',$/m.exec(record)?.[1];
    return id === undefined || ids.has(id);
  });
  return kept.length === 0 ? null : `${[head, ...kept].join("").trimEnd()}\n`;
}

const HEADER = "import { Record } from '@servicenow/sdk/core'";

// The generated Fluent for one module's facts: its entries only, each naming its container by
// sys_id. The container is never restated (ADR-0042 item 3): in the build, SDK 4.14 would write
// it with these entries as one update that replaces the whole layout (ADR-0046). Empty when
// nothing is to be added.
export function ensureSource(
  pack: string,
  module: string,
  resolved: readonly { fact: ListFact; state: ListState }[],
): { readonly text: string } {
  const entries = entriesOf(pack, resolved);
  if (entries.length === 0) return { text: "" };
  const lines = [
    `// Generated by snagentic accelerator install from modules/${module}/ensure.yaml (ADR-0042): do not edit.`,
    HEADER,
    "",
  ];
  for (const entry of entries) {
    lines.push(
      "Record({",
      `    $id: '${entry.id}',`,
      "    table: 'sys_ui_related_list_entry',",
      `    data: { list_id: '${entry.container}', related_list: ${quote(entry.list)}, position: ${entry.position} },`,
      "})",
      "",
    );
  }
  return { text: lines.join("\n") };
}
