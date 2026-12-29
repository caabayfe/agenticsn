import type { ActivationProgress } from "../../plugins/index";
import type { RowProblem, RowsLeft } from "../data/domain/row-problems";
import type { ImportStatus } from "../data/ports";
import type { ListFact, ListState } from "../layouts/domain/ensure";
import type { FormFieldFact, SectionState } from "../layouts/domain/ensure-form";
import type { PlatformAction } from "../pack/domain/manifest-types";
import type { OpenSet } from "../plan/domain/earlier-sets";
import type { InstallRecord } from "../plan/domain/install-plan";
import type { PlannedDeletion } from "../plan/domain/module-deletions";
import type { AffectedCounter, SettingRow } from "../plan/ports";
import type { StopKind } from "./domain/install-stop";
import type { SavedRecord } from "./domain/saved-since";

// The component changes of an install, each through the platform's installer.
interface ComponentSteps {
  // Activates an installed, inactive plugin and waits for the platform's installer to finish.
  activatePlugin(id: string, signal: AbortSignal): Promise<{ readonly seconds: number }>;
  // Installs a store application at this version, with its own demo data when asked (ADR-0048),
  // and waits for the platform's installer.
  installApp(
    scope: string,
    version: string,
    demoData: boolean,
    signal: AbortSignal,
  ): Promise<{ readonly seconds: number }>;
  // Upgrades an installed store application to this version over the one it has, and waits for
  // the platform's installer (ADR-0070). An application already at this version or newer is left
  // as it is: a resumed upgrade asks for nothing.
  upgradeApp(
    scope: string,
    version: string,
    signal: AbortSignal,
  ): Promise<{ readonly seconds: number }>;
  // The instance's progress for a component change an earlier run lost (spec 011, I3 c).
  progress(progressId: string, signal: AbortSignal): Promise<ActivationProgress>;
}

// An action's state on the instance (ADR-0066, decision 2): still as shipped or not yet done, so it
// applies; done; changed by someone, so kept; or not possible yet, and why.
export type ActionCheck =
  // A run-job's detail names its script's hash: a job runs again only when its script changed.
  | { readonly state: "applies"; readonly detail?: string }
  | { readonly state: "done" | "kept" | "not-yet"; readonly detail: string };

// The platform actions an install performs on the instance (ADR-0066).
export interface PlatformActions {
  // Read-only.
  check(action: PlatformAction, signal: AbortSignal): Promise<ActionCheck>;
  apply(action: PlatformAction, signal: AbortSignal): Promise<void>;
  // Runs `work` with snagentic's platform actions update set, set to ignore, as the installer's
  // current one, and puts the installer's current application and update set back afterwards.
  apart(work: () => Promise<void>, signal: AbortSignal): Promise<void>;
  // Counts a data job's records, before and after it runs, for the report.
  readonly affected?: AffectedCounter;
}

// The steps an install runs, each one an existing use case (ADR-0038, item 2): the install only
// orders them, skips what is done and records what happened. Every write goes through these.
export interface InstallSteps extends ComponentSteps {
  // pull, then integrate: the mirror (and its component inventory) catches up with the instance.
  refresh(signal: AbortSignal): Promise<void>;
  // The records this workspace delivered that the mirror shows saved on the instance since.
  savedSince(signal: AbortSignal): Promise<readonly SavedRecord[]>;
  // Sets system properties a development instance needs, apart from every promoted update set
  // (ADR-0047): those it changed, and those the instance lacks. Each purpose writes in an update
  // set of its own: ATF test execution, or the demo modules' settings (ADR-0049).
  developmentSettings(
    values: Readonly<Record<string, string>>,
    signal: AbortSignal,
    purpose: "tests" | "demo",
  ): Promise<{ readonly changed: readonly string[]; readonly missing: readonly string[] }>;
  // Writes a setting's value in the update set the `label` names: its batch for a global
  // property, its child for the property's scope otherwise, with the user's current application
  // and update sets put back (ADR-0064).
  writeSetting(
    target: { readonly label: string; readonly property: SettingRow; readonly value: string },
    signal: AbortSignal,
  ): Promise<void>;
  // accelerator add for these modules: the workspace files it wrote, and those the merge left in
  // conflict.
  add(
    modules: readonly string[],
    signal: AbortSignal,
  ): Promise<{ readonly copied: readonly string[]; readonly conflicts: readonly string[] }>;
  // fluent-keys for the projects holding these files, committed (rule SN-MNT-010).
  keys(paths: readonly string[], signal: AbortSignal): Promise<void>;
  // take-over for the out-of-box records a module declares whole (ADR-0038 item 8): those
  // untouched since shipped become this branch's; customized or absent ones are named.
  takeOver(
    // A restated record is the instance's own copy plus the module's change: taken over even when
    // the client customized it (form_field, D1).
    records: readonly {
      readonly table: string;
      readonly sysId: string;
      readonly restated?: true;
    }[],
    signal: AbortSignal,
  ): Promise<{
    readonly taken: number;
    readonly customized: readonly string[];
    readonly absent: readonly string[];
  }>;
  // Those of the shipped records that someone changed on the instance and this branch does not
  // own, which take-over would refuse. Read before their modules are added (ADR-0082).
  changedThere(
    records: readonly { readonly table: string; readonly sysId: string }[],
    signal: AbortSignal,
  ): Promise<readonly { readonly table: string; readonly sysId: string }[]>;
  // plan_push under `label`. A record held only in update sets of `own` labels (this install's
  // own, from an earlier run) is no collision: the install changes its own records. The plan
  // builds the whole workspace, which other packs and modules share: it deletes only the records
  // `scope.deletions` names, those the approved install plan lists for the step's modules.
  planPush(
    label: string,
    signal: AbortSignal,
    own: readonly string[],
    scope: {
      readonly deletions: readonly PlannedDeletion[];
      // Units observed missing on the instance, planned whatever their ledger says (ADR-0042).
      readonly recheckUnits?: readonly string[];
    },
  ): Promise<{
    readonly planId: string;
    readonly ready: boolean;
    readonly units: number;
    readonly problems: readonly string[];
    // What those problems mean for the person; "other" where there are none.
    readonly stop: StopKind;
    // Records the plan deletes although someone changed them on the instance since they agreed
    // with source, as "<table> <name>" (ADR-0063): the report names them.
    readonly changedDeletions: readonly string[];
    // Deletions the workspace holds that `scope.deletions` does not name, as "<table> <name>":
    // not pushed, left pending for the install that lists them.
    readonly withheld: readonly string[];
  }>;
  push(
    planId: string,
    label: string,
    signal: AbortSignal,
  ): Promise<{
    readonly units: number;
    readonly notApplied: number;
    readonly notCaptured: number;
    // The update names of loaded units the update set did not record, the platform's refusals
    // aside: what to look for on the instance.
    readonly uncaptured: readonly string[];
    readonly updateSets: readonly string[];
    // Each unit not applied as built, with what the instance holds otherwise.
    readonly mismatched: readonly string[];
    // Records the platform skipped during the load, by table and reason, with their action.
    readonly refused: readonly {
      readonly table: string;
      readonly reason: string;
      readonly records: readonly string[];
      readonly action: string;
    }[];
  }>;
  load(
    modules: readonly string[],
    source: { readonly kind: "demo" } | { readonly kind: "directory"; readonly directory: string },
    // The domain the rows go into, by name; null where the instance has no domains.
    domain: string | null,
    signal: AbortSignal,
  ): Promise<{
    readonly entities: readonly {
      readonly entity: string;
      readonly counts: Readonly<Record<ImportStatus, number>>;
      readonly left: readonly RowsLeft[];
      readonly failed: readonly string[];
      readonly problems: readonly RowProblem[];
    }[];
    readonly complete: boolean;
  }>;
  // Sets these update sets (top-level) to complete on the development instance; their scope
  // children follow (spec 011, spike S-U).
  completeUpdateSets(sets: readonly OpenSet[], signal: AbortSignal): Promise<void>;
  // The related-list layouts the facts name, read live, one per fact in order (ADR-0042).
  layouts(facts: readonly ListFact[], signal: AbortSignal): Promise<readonly ListState[]>;
  // The form sections the facts name, read live, one per fact in order (ADR-0042 form_field).
  sections(facts: readonly FormFieldFact[], signal: AbortSignal): Promise<readonly SectionState[]>;
  // The workspace's project for an application scope, made when it has none (a workspace's
  // section belongs to the workspace application); the files it made, to commit.
  project(scope: {
    readonly name: string;
    readonly sysId: string;
  }): Promise<{ readonly path: string; readonly written: readonly string[] }>;
  // Writes a workspace file (the plan and the report), relative to the workspace root.
  writeFile(path: string, text: string): Promise<void>;
  // A workspace file's text, relative to the workspace root; null when there is none.
  readFile(path: string): Promise<string | null>;
  // Removes a workspace file, relative to the workspace root; committing its path records it.
  removeFile(path: string): Promise<void>;
  // The names of a workspace directory's files, relative to the workspace root, sorted.
  listFiles(directory: string): Promise<readonly string[]>;
  commit(paths: readonly string[], message: string): Promise<string>;
}

// The instance's install journal (local state, never committed). Two installs never run at
// once: install holds the workspace lock, as every command that changes the instance does.
export interface InstallJournal {
  read(): Promise<InstallRecord | null>;
  write(record: InstallRecord): Promise<void>;
  clear(): Promise<void>;
}
