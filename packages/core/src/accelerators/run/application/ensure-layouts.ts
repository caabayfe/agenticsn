import type { Adoption } from "../../add/domain/materialize";
import {
  type EnsureFact,
  ensureEntryId,
  ensureFilePath,
  ensureSource,
  factStatus,
  isFormFieldFact,
  isListColumnFact,
  isListFact,
  type ListFact,
  withoutDropped,
} from "../../layouts/domain/ensure";
import type { InstallSteps } from "../ports";
import { ensureColumns } from "./ensure-columns";
import { ensureForms, type FormDelivery } from "./ensure-forms";

// Ensure rules at install time (ADR-0042): the layouts a module adds to are read live, after any
// plugin activation, and its lists to add are generated as Fluent in the module's build.

type EnsureSteps = Pick<
  InstallSteps,
  | "layouts"
  | "sections"
  | "columnLists"
  | "project"
  | "writeFile"
  | "readFile"
  | "removeFile"
  | "listFiles"
  | "commit"
>;

// The layouts and forms the modules add to (ADR-0042): related lists, then form fields, then the
// columns they swap in lists.
export async function ensureLayouts(
  deps: { readonly steps: EnsureSteps },
  pack: string,
  facts: readonly EnsureFact[],
  delivery: FormDelivery,
  signal: AbortSignal,
): Promise<{
  readonly adoptions: Adoption[];
  readonly written: readonly string[];
  readonly recheckUnits: readonly string[];
}> {
  const lists = await ensureLists(deps, pack, facts.filter(isListFact), delivery.modules, signal);
  const forms = await ensureForms(deps, pack, facts.filter(isFormFieldFact), delivery, signal);
  const swaps = facts.filter(isListColumnFact);
  const columns = await ensureColumns(deps, pack, swaps, delivery, signal);
  return {
    adoptions: [...lists.adoptions, ...forms.adoptions, ...columns.adoptions],
    written: [...lists.written, ...forms.written, ...columns.written],
    recheckUnits: lists.recheckUnits,
  };
}

type ListSteps = Pick<
  InstallSteps,
  "layouts" | "writeFile" | "readFile" | "removeFile" | "listFiles" | "commit"
>;

// The related lists the modules add to: each fact read live after the components, so a plugin
// that replaced a layout is found by table and view; the lists to add become a generated Fluent
// file per module, committed. The container is never in the build: SDK 4.14 would write it with
// the build's entries as one update that replaces the whole layout (ADR-0046).
async function ensureLists(
  deps: { readonly steps: ListSteps },
  pack: string,
  facts: readonly ListFact[],
  modules: readonly string[],
  signal: AbortSignal,
): Promise<{
  readonly adoptions: Adoption[];
  readonly written: readonly string[];
  readonly recheckUnits: readonly string[];
}> {
  const { written, recheckUnits, without } =
    facts.length === 0
      ? { written: [], recheckUnits: [], without: [] }
      : await writeEntries(deps, pack, facts, signal);
  const none = modules.filter((id) => !facts.some((fact) => fact.capability === id));
  const empty = [...none, ...without];
  const removed = [...(await removeContainerFiles(deps)), ...(await removeLists(deps, empty))];
  if (written.length + removed.length > 0) {
    await deps.steps.commit(
      [...written, ...removed],
      "chore(snagentic): the layouts the accelerator adds to",
    );
  }
  return { adoptions: [], written, recheckUnits };
}

// Writes each module's entries: the files written, the units to read again, and the modules whose
// file holds none any more.
async function writeEntries(
  deps: { readonly steps: ListSteps },
  pack: string,
  facts: readonly ListFact[],
  signal: AbortSignal,
): Promise<{ written: string[]; recheckUnits: string[]; without: string[] }> {
  const states = await deps.steps.layouts(facts, signal);
  const resolved = facts.flatMap((fact, i) => {
    const state = states[i];
    return state === undefined ? [] : [{ fact, state }];
  });
  const written: string[] = [];
  const without: string[] = [];
  for (const module of [...new Set(facts.map((f) => f.capability))]) {
    const source = ensureSource(
      pack,
      module,
      resolved.filter((r) => r.fact.capability === module),
    );
    const path = ensureFilePath(module);
    const held = await deps.steps.readFile(path);
    // Nothing to add, where somebody else adds every list: the file keeps the entries it has,
    // without those of the lists the module dropped (ADR-0095).
    const own = facts.filter((f) => f.capability === module).map((f) => ensureEntryId(pack, f));
    const text = source.text || withoutDropped(held ?? "", new Set(own));
    if (text === null) without.push(module);
    else if (source.text !== "" || text !== held) {
      await deps.steps.writeFile(path, text);
      written.push(path);
    }
  }
  const recheckUnits = resolved.flatMap(({ fact, state }) => {
    const id = ensureEntryId(pack, fact);
    return factStatus(fact, state, id) === "missing" ? [`sys_ui_related_list_entry_${id}`] : [];
  });
  return { written, recheckUnits, without };
}

const FLUENT = "source/global/src/fluent";
const CONTAINER_FILE = /^ensure-list-[0-9a-f]{32}\.now\.ts$/;

// The generated files of modules that no longer add a related list: with the file, its entries
// leave the build, and the approved plan deletes them (ADR-0095).
async function removeLists(
  deps: { readonly steps: Pick<ListSteps, "removeFile" | "readFile"> },
  modules: readonly string[],
): Promise<string[]> {
  const removed: string[] = [];
  for (const path of modules.map(ensureFilePath)) {
    if ((await deps.steps.readFile(path)) === null) continue;
    await deps.steps.removeFile(path);
    removed.push(path);
  }
  return removed;
}

// The container files snagentic 2.15 and earlier generated beside the entries: all of them, as
// the workspace also holds modules this install does not deliver (pdi2, 2026-11-07). Removing one
// deletes nothing on the instance: the plan forgets a container its built entries still name, or
// that the platform ships.
async function removeContainerFiles(deps: {
  readonly steps: Pick<ListSteps, "removeFile" | "listFiles">;
}): Promise<string[]> {
  const removed: string[] = [];
  for (const name of await deps.steps.listFiles(FLUENT)) {
    if (!CONTAINER_FILE.test(name)) continue;
    const path = `${FLUENT}/${name}`;
    await deps.steps.removeFile(path);
    removed.push(path);
  }
  return removed;
}
