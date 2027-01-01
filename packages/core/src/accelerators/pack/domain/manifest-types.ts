import type { InstanceKind } from "../../../kernel/instance-kind";
// An accelerator pack's manifest (ADR-0026, format 2 by ADR-0038): accelerator.yaml for the pack,
// and one modules/<module>/module.yaml per module. A module is called a capability in the code.

// A plugin or a store application a module needs, installed by the platform's installer.
export interface Component {
  readonly kind: "plugin" | "app";
  // A plugin id, or an application's scope.
  readonly id: string;
  // null: any version.
  readonly minVersion: string | null;
  readonly entitlement: "free" | "licensed";
  // A licensed component's licence, one of the pack's (ADR-0059); absent: its own id names it.
  readonly licence?: string;
  // A store application whose own demo data loads with --demo, on development only (ADR-0048).
  readonly demoData?: true;
}

// A template column's rules: a mandatory field, and a reference to another entity's key.
export interface DataColumn {
  readonly name: string;
  readonly required: boolean;
  // The entity whose business key this column holds, or null.
  readonly references: string | null;
  // The field of the record it names, where that is not another entity of the pack (a role's name).
  readonly by: string | null;
  // The target table's field the column fills, or null when the manifest does not name it.
  readonly field: string | null;
  // Only domain separation uses it (a group's company): mandatory in every row on an instance
  // that separates data by domain, dropped elsewhere (spec 011, section 15).
  readonly domain: boolean;
}

// A platform field a module reads, which the instance must have (plan gap G13): checked against
// the mirror before an install. `stop` blocks the module; `warn` installs it, saying what is lost.
export interface RequiredField {
  readonly table: string;
  readonly field: string;
  // The plugin that ships the field, to repair or activate when it is missing; null when unnamed.
  readonly from: string | null;
  readonly whenMissing: "stop" | "warn";
  // What the module loses without it (for `warn`).
  readonly note: string | null;
}

// A kind of record the pack loads per instance through an import set table (spike S-B).
export interface DataEntity {
  readonly entity: string;
  // The template file in a data directory: <entity>.csv unless the manifest names another.
  readonly file: string;
  readonly columns: readonly DataColumn[];
  // The import set table; its transform map coalesces on `key`.
  readonly table: string;
  // The table its transform map writes, shown in the install plan; null when not named.
  readonly target: string | null;
  readonly key: readonly string[];
  // Entities that must be loaded first (their records are referenced).
  readonly after: readonly string[];
  // Rows the pack owns carry a fixed sys_id in a sys_id column (ADR-0038, item 7): anchors.
  readonly anchors: boolean;
  // Its transform map changes only the records it created: a row that finds a client's leaves it as
  // it is (ADR-0087). Absent for any other entity.
  readonly ownOnly?: true;
  // The module's demo file holds rows every client starts from (ADR-0091), not demo records.
  readonly defaults?: true;
  // The plugin or application that ships the target table, for every column's field; null when
  // unnamed (spec 011, §15).
  readonly from: string | null;
}

// An on-demand scheduled job (sysauto_script) a module ships, which a platform admin runs once
// after the install (Execute Now): no job or rule may apply the configuration by itself
// (ADR-0062).
export interface SetupJob {
  // The job's name, as the admin finds it under Scheduled Jobs.
  readonly job: string;
  // What running it sets up, in one line.
  readonly note: string;
}

// A ServiceNow setting a module needs that names one record, set by the install from the
// client's data or the default (ADR-0064): the record's sys_id differs from instance to instance.
export interface ModuleSetting {
  // The system property, which holds the record's sys_id, or a plain value (ADR-0067).
  readonly property: string;
  // The record's table, and the field that finds it by its business key; both absent for a
  // setting that holds a plain value.
  readonly table?: string;
  readonly by?: string;
  // The `by` value of the record named when the client's data names none, or the plain value.
  readonly default?: string;
  // What ServiceNow ships the property with (sys_ids for a record setting): treated as unset, as
  // an empty value is.
  readonly shipped: readonly string[];
  // The module ships the property itself, so its source holds the default: only the client's data
  // sets it (ADR-0085). Absent for ServiceNow's own.
  readonly own?: true;
  // What the setting does, in one line.
  readonly note: string;
}

// The instances an action runs on (ADR-0066): development always, since test and production only
// repeat what a development install recorded.

interface ActionBase {
  readonly on: readonly InstanceKind[];
  // It needs records only promotion brings to test and production (ADR-0066, decision 5).
  readonly after?: "promotion";
}

// The records a data job changes: the plan counts them before it runs (ADR-0066, jobs by risk).
export interface AffectedRecords {
  readonly table: string;
  // An encoded query on indexed fields (ADR-0016).
  readonly query: string;
}

// One action of the closed catalogue (ADR-0066): activate shipped skills, switch on a Now Assist
// deployment, or run a scheduled job the pack or ServiceNow ships, once.
export type PlatformAction =
  | (ActionBase & { readonly type: "skills"; readonly names: readonly string[] })
  | (ActionBase & { readonly type: "assistant"; readonly deployment: string })
  | (ActionBase & {
      readonly type: "run-job";
      readonly job: string;
      // settings: it only configures, through ServiceNow's own API; data: it changes records.
      readonly kind: "settings" | "data";
      // A data job's records; a settings job has none.
      readonly affects?: AffectedRecords;
      // What running the job does, in one line.
      readonly note: string;
    });

// A module of another pack a module needs installed on the instance first (ADR-0068): another
// pack's install brings it, and the plan checks it is there, never installing it.
export interface ModuleRequirement {
  readonly pack: string;
  readonly module: string;
  // What the requiring module needs it for, in one line.
  readonly why: string;
}

// A process the pack's modules belong to: incident, change, the shared foundations (ADR-0072).
export interface PackProcess {
  readonly id: string;
  // The name a person reads.
  readonly label: string;
  // When a client picks it, in one line (ADR-0084).
  readonly when?: string;
  // Picked, it adds only the modules whose needs are met: it never brings another process.
  readonly follows?: true;
  // Why nobody should pick it yet, in one line: only its modules' names install it (ADR-0089).
  readonly notReady?: string;
}

export interface Capability {
  readonly id: string;
  // Names the module's update sets.
  readonly label: string;
  readonly dependsOn: readonly string[];
  // The pack's process it belongs to (ADR-0072); absent when it names none.
  readonly process?: string;
  // Modules of other packs it needs installed first (ADR-0068); absent when it names none.
  readonly requires?: readonly ModuleRequirement[];
  readonly components: readonly Component[];
  readonly data: readonly DataEntity[];
  // Declared in module.yaml's `fields`; the data columns' fields are added when checked.
  readonly fields: readonly RequiredField[];
  // A demo module: installed only with --demo (ADR-0048).
  readonly demo?: true;
  // A demo module's system properties and values, set with --demo on development (ADR-0049).
  readonly demoSettings?: Readonly<Record<string, string>>;
  // What it leaves to the client once it is installed, in one sentence (ADR-0095).
  readonly afterwards?: string;
  // Its setup jobs, in the order to run them; absent when it names none (ADR-0062).
  readonly setup?: readonly SetupJob[];
  // The ServiceNow settings it names, set by the install (ADR-0064); absent when it names none.
  readonly settings?: readonly ModuleSetting[];
  // What the install performs on every instance, in order (ADR-0066); absent when it names none.
  readonly actions?: readonly PlatformAction[];
}

export interface Manifest {
  readonly id: string;
  readonly version: string;
  readonly requires: { readonly snagentic: string };
  // Platform releases the pack was tested on (lowercase family names); empty: none recorded.
  readonly tested: readonly string[];
  // The licences its licensed components name, by id, with the subscription each stands for (ADR-0059).
  readonly licences: Readonly<Record<string, string>>;
  // The licences each one includes, by id, for those that include any (ADR-0089).
  readonly licenceIncludes: Readonly<Record<string, readonly string[]>>;
  // Its processes, in the order it lists them (ADR-0072); none when it lists none.
  readonly processes: readonly PackProcess[];
  // By id.
  readonly capabilities: readonly Capability[];
}
