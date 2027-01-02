import type { InstallPlan, PlannedComponent } from "./install-plan";
import type { PlannedChanges, PlannedDeletion, RecordCounts } from "./planned-changes";
import { namedRecord, wordsOf } from "./record-words";
import { setupJobs } from "./setup-jobs";

// The first page of an install plan (ADR-0095): five lines, for a person who decides and does not
// know the pack. The document, the terminal and the console show the same ones; every long list
// comes after them. Pure.

export const FIRST_PAGE_PARTS = ["add", "change", "delete", "no-undo", "afterwards"] as const;

// Something a person does once the install ends, and the module whose sheet says how.
interface Afterwards {
  readonly text: string;
  readonly module: string;
}

export interface FirstPageLine {
  readonly part: (typeof FIRST_PAGE_PARTS)[number];
  readonly title: string;
  readonly text: string;
  // The records that go, or what is left to a person: each on a line of its own.
  readonly items?: readonly string[];
  readonly steps?: readonly Afterwards[];
}

export interface FirstPage {
  // What is installed, and where.
  readonly title: string;
  readonly lines: readonly FirstPageLine[];
}

// A page that names more than this is a list: it counts them by kind, and the list comes after.
const NAMED = 8;

const count = (n: number): string => n.toLocaleString("en-US");
const counted = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;

function joined(parts: readonly string[]): string {
  const last = parts.at(-1) ?? "";
  return parts.length < 2 ? last : `${parts.slice(0, -1).join(", ")} and ${last}`;
}

const total = ({ work, lists, tests }: RecordCounts) => work + lists + tests;

const split = ({ work, lists, tests }: RecordCounts) =>
  joined([
    ...(work > 0 ? [`${count(work)} that do the work`] : []),
    ...(lists > 0 ? [`${count(lists)} that load your lists`] : []),
    ...(tests > 0 ? [counted(tests, "test")] : []),
  ]);

const UNKNOWN = "not known, because this version could not be built here: see what stops it";

function addLine(changes: PlannedChanges | null): FirstPageLine {
  const line = { part: "add", title: "We add" } as const;
  if (changes === null) return { ...line, text: UNKNOWN };
  const { added, updated } = changes;
  const fresh =
    total(added) === 0 ? "" : `${counted(total(added), "record")} of ours: ${split(added)}`;
  // A build that only writes a record differently counts too: the push compares them one by one.
  const there =
    total(updated) === 0 ? "" : `up to ${count(total(updated))} of ours already there, changed`;
  if (fresh === "") return { ...line, text: there === "" ? "nothing" : `nothing new; ${there}` };
  return { ...line, text: there === "" ? fresh : `${fresh}. Besides, ${there}` };
}

// Records by kind, the largest first; the tables with no word of their own come last, together.
function byKind(
  records: readonly (Pick<PlannedDeletion, "table" | "column"> & { readonly off?: boolean })[],
): string {
  const kinds = [...Map.groupBy(records, (r) => wordsOf(r).many)];
  const rank = (many: string, n: number) => (many === "others" ? -1 : n);
  const parts = kinds
    .sort(([a, x], [b, y]) => rank(b, y.length) - rank(a, x.length))
    .map(([many, group]) => {
      const one = many === "others" ? "other" : wordsOf(group[0] ?? { table: "" }).one;
      const off = group.filter((r) => r.off === true).length;
      const said = counted(group.length, one, many);
      if (off === 0) return said;
      return `${said} (${off === group.length ? "" : `${count(off)} of them `}switched off)`;
    });
  return joined(parts);
}

const nameOrCount = (records: readonly Pick<PlannedDeletion, "table" | "name" | "column">[]) =>
  records.length > NAMED ? byKind(records) : joined(records.map(namedRecord));

// What the version puts on ServiceNow's own forms and lists, and is not there yet.
function formsText({ onForms: { fields, lists, columns } }: PlannedChanges): string[] {
  const parts = [
    ...(fields > 0 ? [counted(fields, "field")] : []),
    ...(lists > 0 ? [counted(lists, "related list")] : []),
  ];
  const count = (wanted: string) => columns.filter(({ status }) => status === wanted).length;
  const [swapped, back] = [count("missing"), count("put-back")];
  return [
    ...(parts.length === 0 ? [] : [`we put ${joined(parts)} on its forms`]),
    ...(swapped === 0 ? [] : [`we change ${counted(swapped, "column")} in its lists`]),
    ...(back === 0 ? [] : [`we put ${counted(back, "column")} of its lists back`]),
  ];
}

function returnedText({ returned }: PlannedChanges): string[] {
  const back = returned.filter((r) => r.restored);
  const left = returned.filter((r) => !r.restored);
  return [
    ...(back.length === 0
      ? []
      : [`${nameOrCount(back)} ${back.length === 1 ? "goes" : "go"} back to ServiceNow's version`]),
    ...(left.length === 0 ? [] : [`we no longer change ${nameOrCount(left)}`]),
  ];
}

const capital = (text: string) => `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;

const stillChanged = (records: number) =>
  records === 1
    ? "The record we had already changed stays as it is"
    : `The ${count(records)} records we had already changed stay as they are`;

function changeLine(plan: InstallPlan): FirstPageLine {
  const { changes } = plan;
  const line = { part: "change", title: "We change" } as const;
  if (changes === null) return { ...line, text: UNKNOWN };
  const { true: before = [], false: theirs = [] } = Object.groupBy(changes.theirs, (r) =>
    r.already ? "true" : "false",
  );
  const others = [...formsText(changes), ...returnedText(changes)];
  const rest = before.length === 0 ? [] : [stillChanged(before.length)];
  if (theirs.length > 0) {
    const which = `${count(theirs.length)} of ServiceNow's records: ${byKind(theirs)}. The list says why for each one`;
    return { ...line, text: [which, ...others.map(capital), ...rest].join(". ") };
  }
  const nothing = `nothing ${before.length === 0 ? "" : "new "}of ServiceNow's`;
  const [first, ...more] = others;
  const said = first === undefined ? nothing : `${nothing}, but ${first}`;
  return { ...line, text: [said, ...more.map(capital), ...rest].join(". ") };
}

function deleteLine(plan: InstallPlan): FirstPageLine {
  const line = { part: "delete", title: "We delete" } as const;
  if (plan.changes === null) return { ...line, text: UNKNOWN };
  const { deletions } = plan.changes;
  if (deletions.length === 0) return { ...line, text: "nothing" };
  const why = `which version ${plan.version} no longer has`;
  const text = `${count(deletions.length)} of ours, ${why}`;
  return deletions.length > NAMED
    ? { ...line, text: `${text}: ${byKind(deletions)}. The list names each one` }
    : { ...line, text, items: deletions.map(namedRecord) };
}

// A field or a table of ours that goes takes the client's data with it. The fields of a table that
// goes are not named again.
function losingData(deletions: readonly PlannedDeletion[]): PlannedDeletion[] {
  const going = new Set(
    deletions.flatMap(({ column }) => (column?.field === "" ? [column.table] : [])),
  );
  return deletions.filter(
    ({ table, column }) =>
      table === "sys_db_object" || (table === "sys_dictionary" && !going.has(column?.table ?? "")),
  );
}

const SWITCHES: ReadonlySet<PlannedComponent["action"]> = new Set([
  "activate",
  "install",
  "upgrade",
]);

function undoLine(plan: InstallPlan): FirstPageLine {
  const on = new Set([
    ...plan.components.filter((c) => SWITCHES.has(c.action)).map((c) => c.id),
    ...(plan.updates ?? []).map((u) => u.scope),
  ]);
  const data = losingData(plan.changes?.deletions ?? []);
  const there = plan.components.filter((c) => c.action === "none").length;
  const parts = [
    ...(on.size === 0
      ? []
      : [
          `the ${counted(on.size, "ServiceNow app")} we switch on or update: ${
            on.size > NAMED ? "the list names them" : joined([...on])
          }`,
        ]),
    ...(data.length === 0 ? [] : [`the data in ${nameOrCount(data)}`]),
  ];
  const has =
    there === 0
      ? ""
      : `. The instance already has the ${counted(there, "ServiceNow app")} it needs`;
  return {
    part: "no-undo",
    title: "Can't be undone:",
    text: parts.length === 0 ? `nothing${has}` : parts.join("; "),
  };
}

// What the install leaves to a person: a setting nobody gave a value, a job to run once, and what
// a module says the client does.
function afterwards(plan: InstallPlan): Afterwards[] {
  const noted = new Map(plan.modules.flatMap((m) => (m.own ?? []).map((s) => [s.property, s])));
  const unset = (plan.changes?.unset ?? []).flatMap((property) => {
    const setting = noted.get(property);
    const given = plan.settings?.some((s) => s.property === property && s.record !== null);
    return setting === undefined || given === true ? [] : [setting];
  });
  const unnamed = (plan.settings ?? []).filter((s) => s.record === null);
  return [
    ...[...unset, ...unnamed].map(({ note, module }) => ({ text: `Give ${note}`, module })),
    ...setupJobs(plan.modules).map((j) => ({
      text: `Run the job "${j.job}" once (Execute Now): ${j.note}`,
      module: j.modules[0] ?? "",
    })),
    ...plan.modules.flatMap(({ afterwards: text, id }) =>
      text === undefined ? [] : [{ text, module: id }],
    ),
  ];
}

function afterwardsLine(plan: InstallPlan): FirstPageLine {
  const steps = afterwards(plan);
  const line = { part: "afterwards", title: "You do afterwards:" } as const;
  return steps.length === 0
    ? { ...line, text: "nothing" }
    : { ...line, text: counted(steps.length, "thing"), steps };
}

export function firstPage(plan: InstallPlan): FirstPage {
  return {
    title: `${plan.title} on ${plan.instance.name} (${plan.instance.kind})`,
    lines: [
      addLine(plan.changes),
      changeLine(plan),
      deleteLine(plan),
      undoLine(plan),
      afterwardsLine(plan),
    ],
  };
}
