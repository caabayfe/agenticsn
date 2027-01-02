import { type Fields, fieldsOf, trimmedText } from "../../../kernel/untyped";
import { graphProblems } from "./capability-graph";
import { actionsOf, repeatedJobs } from "./manifest-actions";
import { licencesFrom } from "./manifest-licences";
import { processesOf, processOf, readinessProblems } from "./manifest-processes";
import { requiresOf } from "./manifest-requires";
import { repeatedSettings, settingsOf } from "./manifest-settings";
import type {
  Capability,
  Component,
  DataColumn,
  DataEntity,
  Manifest,
  PackProcess,
  RequiredField,
  SetupJob,
} from "./manifest-types";

// Reads a pack's manifest (ADR-0026, format 2 by ADR-0038): accelerator.yaml with its modules
// under `modules` (packDocument assembles it). Pure: the document comes parsed.

export type ManifestOutcome =
  | { readonly ok: true; readonly manifest: Manifest }
  | { readonly ok: false; readonly problems: readonly string[] };

const ID = /^[a-z0-9][a-z0-9_-]*$/;
const VERSION = /^\d+\.\d+\.\d+$/;

const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const texts = (value: unknown) => list(value).map(trimmedText).filter(Boolean);

function component(
  value: unknown,
  say: (problem: string) => void,
  licences: Readonly<Record<string, string>>,
): Component | null {
  const fields = fieldsOf(value);
  const id = trimmedText(fields?.["id"]);
  if (fields === null || id === "") return null;
  const minVersion = trimmedText(fields["minVersion"]);
  const kind = fields["kind"] === "app" ? "app" : "plugin";
  const demoData = fields["demoData"] === true;
  if (demoData && kind === "plugin") say("demoData is for store applications only");
  const entitlement = fields["entitlement"] === "licensed" ? "licensed" : "free";
  const licence = trimmedText(fields["licence"]);
  if (licence !== "" && entitlement === "free") say("licence is for licensed components only");
  else if (licence !== "" && licences[licence] === undefined) {
    say(`licence ${licence} is not one of the pack's licences`);
  }
  return {
    kind,
    id,
    minVersion: minVersion === "" ? null : minVersion,
    entitlement,
    ...(licence === "" ? {} : { licence }),
    ...(demoData && kind === "app" ? { demoData: true as const } : {}),
  };
}

// A module installed without --demo must not need a demo module, which is then left out.
function demoDependencyProblems(capabilities: readonly Capability[]): string[] {
  const demo = new Set(capabilities.filter((c) => c.demo === true).map((c) => c.id));
  return capabilities
    .filter((c) => c.demo !== true)
    .flatMap((c) =>
      c.dependsOn
        .filter((d) => demo.has(d))
        .map(
          (d) =>
            `module ${c.id}: depends on ${d}, a demo module: without --demo it would be installed without it`,
        ),
    );
}

function columnsOf(value: unknown): DataColumn[] {
  return Object.entries(fieldsOf(value) ?? {}).map(([name, rules]) => {
    const r = fieldsOf(rules);
    const references = trimmedText(r?.["references"]);
    const field = trimmedText(r?.["field"]);
    return {
      name,
      required: r?.["required"] === true,
      references: references === "" ? null : references,
      by: trimmedText(r?.["by"]) || null,
      field: field === "" ? null : field,
      domain: r?.["domain"] === true,
    };
  });
}

function entity(value: unknown): DataEntity | null {
  const fields = fieldsOf(value);
  const name = trimmedText(fields?.["entity"]);
  const table = trimmedText(fields?.["table"]);
  const key = texts(fields?.["key"]);
  if (name === "" || table === "" || key.length === 0) return null;
  const file = trimmedText(fields?.["file"]) || `${name}.csv`;
  return {
    entity: name,
    file,
    table,
    target: trimmedText(fields?.["target"]) || null,
    key,
    after: texts(fields?.["after"]),
    columns: columnsOf(fields?.["columns"]),
    anchors: fields?.["anchors"] === true,
    // An entity that keeps another module's ids (idsFrom) has anchors the plan cannot derive.
    ...(fields?.["ownOnly"] === true && fields["idsFrom"] === undefined
      ? { ownOnly: true as const }
      : {}),
    ...(fields?.["defaults"] === true ? { defaults: true as const } : {}),
    from: trimmedText(fields?.["from"]) || null,
  };
}

const FIELD = /^[a-z0-9_]+\.[a-z0-9_]+$/;

// One entry of a module's `fields`: { field: table.field, from?, when_missing?, note? }.
function requiredField(value: unknown, say: (problem: string) => void): RequiredField | null {
  const fields = fieldsOf(value);
  const name = trimmedText(fields?.["field"]);
  const when = trimmedText(fields?.["when_missing"]) || "stop";
  if (!FIELD.test(name)) {
    say("must be table.field");
    return null;
  }
  if (when !== "stop" && when !== "warn") {
    say("when_missing is stop or warn");
    return null;
  }
  const [table = "", field = ""] = name.split(".");
  return {
    table,
    field,
    from: trimmedText(fields?.["from"]) || null,
    whenMissing: when,
    note: trimmedText(fields?.["note"]) || null,
  };
}

// A demo module's demoSettings: property names and their values as text (ADR-0049).
function demoSettingsOf(fields: Fields, say: (problem: string) => void) {
  const declared = fieldsOf(fields["demoSettings"]);
  if (declared === null) return {};
  if (fields["demo"] !== true) say("demoSettings is for demo modules only");
  const settings: Record<string, string> = {};
  for (const [name, value] of Object.entries(declared)) {
    if (typeof value === "string" || typeof value === "boolean") settings[name] = String(value);
    else say(`demoSettings ${name}: its value must be text`);
  }
  return Object.keys(settings).length === 0 ? {} : { demoSettings: settings };
}

// A module's setup: its on-demand jobs to run once after the install, each named once (ADR-0062).
function setupOf(fields: Fields, say: (problem: string) => void) {
  const declared = fields["setup"];
  if (declared === undefined || declared === null) return {};
  if (!Array.isArray(declared)) {
    say("setup is a list of { job, note }");
    return {};
  }
  const jobs: SetupJob[] = [];
  declared.forEach((value, i) => {
    const entry = fieldsOf(value);
    const job = trimmedText(entry?.["job"]);
    const note = trimmedText(entry?.["note"]);
    if (job === "") say(`setup ${i + 1} needs job, the name of the on-demand scheduled job`);
    else if (note === "") say(`setup ${i + 1} needs note, what running the job sets up`);
    else if (jobs.some((j) => j.job === job)) say(`setup ${i + 1} names ${job} again`);
    else jobs.push({ job, note });
  });
  return jobs.length === 0 ? {} : { setup: jobs };
}

// What a module leaves to the client, as the install plan's first page says it (ADR-0095).
function afterwardsOf(fields: Fields, say: (problem: string) => void) {
  const declared = fields["afterwards"];
  if (declared === undefined || declared === null) return {};
  const afterwards = trimmedText(declared);
  if (afterwards !== "" && !afterwards.includes("\n")) return { afterwards };
  say("afterwards is one sentence, on one line: what the client does once it is installed");
  return {};
}

interface PackHead {
  readonly id: string;
  readonly licences: Readonly<Record<string, string>>;
  readonly processes: readonly PackProcess[];
}

function capability(pack: PackHead, id: string, value: unknown, problems: string[]): Capability {
  const fields = fieldsOf(value) ?? {};
  const say = (problem: string) => problems.push(`module ${id}: ${problem}`);
  if (!ID.test(id)) say("its folder name must be lowercase letters, digits, - or _");
  const components = list(fields["components"]).map(
    (p, i) =>
      component(p, (problem) => say(`component ${i + 1}: ${problem}`), pack.licences) ??
      say(`component ${i + 1} needs an id`),
  );
  const data = list(fields["data"]).map(
    (d, i) => entity(d) ?? say(`data ${i + 1} needs entity, table and key`),
  );
  const required = list(fields["fields"]).map((f, i) =>
    requiredField(f, (problem) => say(`field ${i + 1} ${problem}`)),
  );
  return {
    id,
    label: trimmedText(fields["label"]) || `${pack.id}/${id}`,
    dependsOn: texts(fields["dependsOn"]),
    ...processOf(fields["process"], pack.processes, say),
    ...requiresOf(fields, pack.id, say),
    components: components.filter((c): c is Component => typeof c === "object"),
    data: data.filter((d): d is DataEntity => typeof d === "object"),
    fields: required.filter((f): f is RequiredField => f !== null),
    ...(fields["demo"] === true ? { demo: true as const } : {}),
    ...demoSettingsOf(fields, say),
    ...afterwardsOf(fields, say),
    ...setupOf(fields, say),
    ...settingsOf(fields, say),
    ...actionsOf(fields, say),
  };
}

function identity(fields: Fields, problems: string[]) {
  const id = trimmedText(fields["id"]);
  const version = trimmedText(fields["version"]);
  if (!ID.test(id)) problems.push("id must be lowercase letters, digits, - or _");
  if (!VERSION.test(version)) problems.push("version must be major.minor.patch");
  const requires = fieldsOf(fields["requires"]);
  const platform = fieldsOf(fields["platform"]);
  return {
    id,
    version,
    requires: { snagentic: trimmedText(requires?.["snagentic"]) },
    tested: texts(platform?.["tested"]).map((t) => t.toLowerCase()),
    ...licencesFrom(fields["licences"], (problem) => problems.push(problem)),
    processes: processesOf(fields["processes"], (problem) => problems.push(problem)),
  };
}

// Reads and checks a manifest: every problem at once, so the pack's author fixes them together. The
// profiles of a pack released before ADR-0084 are not read: its modules and processes still are.
export function parseManifest(document: unknown): ManifestOutcome {
  const fields = fieldsOf(document);
  if (fields === null) return { ok: false, problems: ["the manifest is not a mapping"] };
  const problems: string[] = [];
  const head = identity(fields, problems);
  const entries = Object.entries(fieldsOf(fields["modules"]) ?? {});
  if (entries.length === 0) problems.push("modules: at least one (modules/<module>/module.yaml)");
  const capabilities = entries
    .map(([id, value]) => capability(head, id, value, problems))
    .sort((a, b) => a.id.localeCompare(b.id));
  problems.push(
    ...demoDependencyProblems(capabilities),
    ...readinessProblems(head.processes, capabilities),
    ...repeatedSettings(capabilities),
    ...repeatedJobs(capabilities),
  );
  if (problems.length > 0) return { ok: false, problems };
  const graph = graphProblems(capabilities);
  return graph.length > 0
    ? { ok: false, problems: graph }
    : { ok: true, manifest: { ...head, capabilities } };
}
