import { fieldOf, fieldsOf } from "../../../kernel/untyped";
import type { ColumnList, ListColumnRecord } from "./ensure-column";
import { type FormFieldFact, formFieldId, type SectionState } from "./ensure-form";

// Removal for form_field facts (form-field-plan.md, section 4 item 6): a fact dropped from a
// module's ensure.yaml takes its own element off the section at the next install, and never
// another one. The install records, per module, the sections it added fields to; a section in
// that record is read again, and an element is the module's only when its sys_id is the one the
// module would derive for that field, so the client's elements and other modules' never match.
// The lists it swapped a column of are in the same record (list_column).
// Pure: the record comes in as text, the sections as SectionState.

export interface FormSectionRecord {
  readonly module: string;
  readonly sysId: string;
  readonly table: string;
  // The view and section as the module's facts named them: the derived ids are built from these.
  readonly view: string;
  readonly caption: string;
}

// Where an install records the sections a pack's modules added fields to on an instance.
export const formRecordPath = (instance: string, pack: string) =>
  `accelerators/installs/${instance}/${pack}-form-sections.json`;

const sectionFile = (sysId: string) => `ensure-section-${sysId}.now.ts`;

type NamedList = Pick<ColumnList, "table" | "view">;

// A list by its table and view: its id changes each time a person saves its layout (pdi15,
// 2027-01-02), and a second file for the same list stops the build.
const columnsFile = ({ table, view }: NamedList) =>
  `ensure-columns-${table}-${view.replace(/[^A-Za-z0-9_]+/g, "-")}.now.ts`;

// The file an install restates a section or a list in, in the project of the scope that owns it.
export const sectionFilePath = (project: string, sysId: string) =>
  `${project}/src/fluent/${sectionFile(sysId)}`;

export const columnsFilePath = (project: string, list: NamedList) =>
  `${project}/src/fluent/${columnsFile(list)}`;

// Whether a workspace file is one the installs of this record restated a section or a list in.
export function restatedBy(record: string | null): (path: string) => boolean {
  const files = new Set([
    ...formRecordOf(record).map((r) => sectionFile(r.sysId)),
    ...listRecordOf(record).map(columnsFile),
  ]);
  return (path) => files.has(/^source\/[^/]+\/src\/fluent\/([^/]+)$/.exec(path)?.[1] ?? "");
}

const SECTION_KEYS = ["module", "sysId", "table", "view", "caption"] as const;
const LIST_KEYS = ["module", "sysId", "table", "view", "column", "inPlaceOf"] as const;

type Recorded<K extends string> = Readonly<Record<K, string>>;

const hasKeys =
  <K extends string>(keys: readonly K[]) =>
  (value: unknown): value is Recorded<K> => {
    const entry = fieldsOf(value) ?? {};
    return keys.every((key) => typeof entry[key] === "string");
  };

// One part of the record; none before the first install that wrote one. An unreadable record
// counts as none: what was the module's is never guessed, so nothing is removed.
function partOf<K extends string>(
  text: string | null,
  part: "sections" | "lists",
  keys: readonly K[],
): Recorded<K>[] {
  if (text === null) return [];
  try {
    const entries = fieldOf(JSON.parse(text), part);
    return Array.isArray(entries) ? entries.filter(hasKeys(keys)) : [];
  } catch {
    return [];
  }
}

// The sections an install added fields to.
export const formRecordOf = (text: string | null): FormSectionRecord[] =>
  partOf(text, "sections", SECTION_KEYS);

// The lists an install swapped a column of, one entry per column.
export const listRecordOf = (text: string | null): ListColumnRecord[] =>
  partOf(text, "lists", LIST_KEYS);

// One entry per `id`, sorted by it, with these keys in this order.
function sorted<K extends string>(
  records: readonly Recorded<K>[],
  keys: readonly K[],
  id: readonly K[],
): object[] {
  const idOf = (r: Recorded<K>) => id.map((key) => r[key]).join("\u0000");
  return [...new Map(records.map((r) => [idOf(r), r])).entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, r]) => Object.fromEntries(keys.map((key) => [key, r[key]])));
}

// The record as committed: one entry per module and section, and per module and column of a list,
// so it is the same text for the same content. Without the lists while there are none.
export function formRecordText(
  records: readonly FormSectionRecord[],
  lists: readonly ListColumnRecord[],
): string {
  const record = {
    sections: sorted(records, SECTION_KEYS, ["module", "sysId"]),
    ...(lists.length === 0
      ? {}
      : { lists: sorted(lists, LIST_KEYS, ["module", "sysId", "column", "inPlaceOf"]) }),
  };
  return `${JSON.stringify(record, null, 2)}\n`;
}

// A recorded section as a fact to read it by: its table, view and caption.
export const probeOf = (record: FormSectionRecord): FormFieldFact => ({
  capability: record.module,
  kind: "form_field",
  table: record.table,
  view: record.view,
  section: record.caption,
  field: "",
  after: "",
  note: "",
});

// The module's elements on a recorded section that none of its facts makes any more.
export function droppedElements(
  pack: string,
  record: FormSectionRecord,
  state: SectionState,
  facts: readonly FormFieldFact[],
): string[] {
  if (state.sysId === null) return [];
  const kept = new Set(facts.map((fact) => formFieldId(pack, fact)));
  const probe = probeOf(record);
  return state.elements
    .filter((element) => {
      const own = formFieldId(pack, { ...probe, field: element.element });
      return element.sysId === own && !kept.has(own);
    })
    .map((element) => element.sysId);
}
