import { graphProblems } from "./capability-graph";
import { actionsOf, repeatedJobs } from "./manifest-actions";
import { processesOf, processOf } from "./manifest-processes";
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

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown): Fields | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const texts = (value: unknown) => list(value).map(text).filter(Boolean);

function component(
  value: unknown,
  say: (problem: string) => void,
  licences: Readonly<Record<string, string>>,
): Component | null {
  const fields = fieldsOf(value);
  const id = text(fields?.["id"]);
  if (fields === null || id === "") return null;
  const minVersion = text(fields["minVersion"]);
  const kind = fields["kind"] === "app" ? "app" : "plugin";
  const demoData = fields["demoData"] === true;
  if (demoData && kind === "plugin") say("demoData is for store applications only");
  const entitlement = fields["entitlement"] === "licensed" ? "licensed" : "free";
  const licence = text(fields["licence"]);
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
    const references = text(r?.["references"]);
    const field = text(r?.["field"]);
    return {
      name,
      required: r?.["required"] === true,
      references: references === "" ? null : references,
      field: field === "" ? null : field,
      domain: r?.["domain"] === true,
    };
  });
}

function entity(value: unknown): DataEntity | null {
  const fields = fieldsOf(value);
  const name = text(fields?.["entity"]);
  const table = text(fields?.["table"]);
  const key = texts(fields?.["key"]);
  if (name === "" || table === "" || key.length === 0) return null;
  const file = text(fields?.["file"]) || `${name}.csv`;
  return {
    entity: name,
    file,
    table,
    target: text(fields?.["target"]) || null,
    key,
    after: texts(fields?.["after"]),
    columns: columnsOf(fields?.["columns"]),
    anchors: fields?.["anchors"] === true,
    from: text(fields?.["from"]) || null,
  };
}

const FIELD = /^[a-z0-9_]+\.[a-z0-9_]+$/;

// One entry of a module's `fields`: { field: table.field, from?, when_missing?, note? }.
function requiredField(value: unknown, say: (problem: string) => void): RequiredField | null {
  const fields = fieldsOf(value);
  const name = text(fields?.["field"]);
  const when = text(fields?.["when_missing"]) || "stop";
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
    from: text(fields?.["from"]) || null,
    whenMissing: when,
    note: text(fields?.["note"]) || null,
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
    const job = text(entry?.["job"]);
    const note = text(entry?.["note"]);
    if (job === "") say(`setup ${i + 1} needs job, the name of the on-demand scheduled job`);
    else if (note === "") say(`setup ${i + 1} needs note, what running the job sets up`);
    else if (jobs.some((j) => j.job === job)) say(`setup ${i + 1} names ${job} again`);
    else jobs.push({ job, note });
  });
  return jobs.length === 0 ? {} : { setup: jobs };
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
    label: text(fields["label"]) || `${pack.id}/${id}`,
    dependsOn: texts(fields["dependsOn"]),
    ...processOf(fields["process"], pack.processes, say),
    ...requiresOf(fields, pack.id, say),
    components: components.filter((c): c is Component => typeof c === "object"),
    data: data.filter((d): d is DataEntity => typeof d === "object"),
    fields: required.filter((f): f is RequiredField => f !== null),
    ...(fields["demo"] === true ? { demo: true as const } : {}),
    ...demoSettingsOf(fields, say),
    ...setupOf(fields, say),
    ...settingsOf(fields, say),
    ...actionsOf(fields, say),
  };
}

function identity(fields: Fields, problems: string[]) {
  const id = text(fields["id"]);
  const version = text(fields["version"]);
  if (!ID.test(id)) problems.push("id must be lowercase letters, digits, - or _");
  if (!VERSION.test(version)) problems.push("version must be major.minor.patch");
  const requires = fieldsOf(fields["requires"]);
  const platform = fieldsOf(fields["platform"]);
  return {
    id,
    version,
    requires: { snagentic: text(requires?.["snagentic"]) },
    tested: texts(platform?.["tested"]).map((t) => t.toLowerCase()),
    licences: Object.fromEntries(
      Object.entries(fieldsOf(fields["licences"]) ?? {}).map(([licence, label]) => [
        licence,
        text(label),
      ]),
    ),
    processes: processesOf(fields["processes"], (problem) => problems.push(problem)),
  };
}

function profilesOf(value: unknown, modules: ReadonlySet<string>, problems: string[]) {
  const profiles: Record<string, readonly string[]> = {};
  for (const [id, members] of Object.entries(fieldsOf(value) ?? {})) {
    const named = texts(members);
    if (!ID.test(id)) problems.push(`profile ${id}: lowercase letters, digits, - or _`);
    if (named.length === 0) problems.push(`profile ${id}: names no module`);
    for (const m of named.filter((m) => !modules.has(m))) {
      problems.push(`profile ${id} names ${m}, which the pack does not have`);
    }
    profiles[id] = named;
  }
  return profiles;
}

// Reads and checks a manifest: every problem at once, so the pack's author fixes them together.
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
  const profiles = profilesOf(fields["profiles"], new Set(entries.map(([id]) => id)), problems);
  problems.push(
    ...demoDependencyProblems(capabilities),
    ...repeatedSettings(capabilities),
    ...repeatedJobs(capabilities),
  );
  if (problems.length > 0) return { ok: false, problems };
  const graph = graphProblems(capabilities);
  return graph.length > 0
    ? { ok: false, problems: graph }
    : { ok: true, manifest: { ...head, profiles, capabilities } };
}
