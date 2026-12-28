import { ruleById } from "../../advice/index";
import type { BuiltUnit } from "../../metadata/domain/unit";
import { evidenceOf, type Finding } from "../domain/findings";
import type { JobKind, RecordVersion, ScriptChecker } from "../ports";
import { finding, JOB_RULES, type RecordFacts } from "./record-checks";
import { versionOf } from "./unit-versions";

// A job a module's actions run is checked with the pack's script includes it reaches, as one
// program (ADR-0066, owner 2026-12-06): a pack job calls its own includes, and what the job writes
// is what they write. Each finding points to the file and line it is in.

interface Segment {
  readonly path: string;
  readonly source: string;
  // The program's line where this source starts.
  readonly start: number;
}

const NAME = /[A-Za-z_$][\w$]*/g;
const scriptOf = (version: RecordVersion) => version.fields["script"] ?? "";

// The includes the source names, then those they name, each once, in the order found.
function reached(source: string, includes: ReadonlyMap<string, RecordVersion>): RecordVersion[] {
  const found: RecordVersion[] = [];
  const seen = new Set<string>();
  const queue = [source];
  for (let text = queue.shift(); text !== undefined; text = queue.shift()) {
    for (const name of new Set(text.match(NAME) ?? [])) {
      const include = includes.get(name);
      if (include === undefined || seen.has(name)) continue;
      seen.add(name);
      found.push(include);
      queue.push(scriptOf(include));
    }
  }
  return found;
}

// The job first, so what the rules say about the job as a whole (line 1) points to it, then the
// includes; their declarations resolve the job's calls wherever they stand.
function programOf(job: RecordVersion, includes: ReadonlyMap<string, RecordVersion>): Segment[] {
  let start = 1;
  return [job, ...reached(scriptOf(job), includes)].map((version) => {
    const source = scriptOf(version);
    const segment = { path: version.files["script"] ?? "", source, start };
    start += source.split("\n").length;
    return segment;
  });
}

function jobProgramFindings(
  checker: ScriptChecker,
  job: RecordVersion,
  kind: JobKind,
  includes: ReadonlyMap<string, RecordVersion>,
  configurationTables: readonly string[],
): Finding[] {
  const segments = programOf(job, includes);
  const result = checker.check(segments.map((s) => s.source).join("\n"), JOB_RULES, {
    className: job.className,
    kind: "server",
    scoped: job.scope !== "global",
    when: "",
    type: "",
    name: job.fields["name"] ?? "",
    scope: job.scope,
    privileges: [],
    job: kind,
    configurationTables: kind.kind === "settings" ? configurationTables : [],
  });
  // A script that does not parse is reported by its own check (SN-MNT-007).
  if (!result.parsed) return [];
  return result.hits.flatMap((hit) => {
    const segment = segments.findLast((s) => s.start <= hit.line);
    const rule = ruleById(hit.ruleId);
    if (segment === undefined || rule === undefined) return [];
    const line = hit.line - segment.start + 1;
    const at = { path: segment.path, field: "script", line, message: hit.message };
    return [finding(rule, { ...at, evidence: evidenceOf(segment.source, [])(line) })];
  });
}

// Every job of the build a module names, changed or not: a job is checked whole, its includes
// with it, so an edit to an include alone is checked too.
export function jobFindings(
  checker: ScriptChecker,
  project: { readonly path: string; readonly scope: string },
  build: { readonly units: readonly BuiltUnit[]; readonly scripts: ReadonlyMap<string, string> },
  facts: RecordFacts,
): Finding[] {
  if (facts.jobs.size === 0) return [];
  const live = build.units.filter((unit) => unit.head.action !== "DELETE");
  const version = (unit: BuiltUnit) => versionOf(unit, project, build.scripts);
  const includes = new Map(
    live
      .filter((unit) => unit.head.table === "sys_script_include")
      .map((unit) => [unit.head.fields["name"] ?? "", version(unit)]),
  );
  return live.flatMap((unit) => {
    const kind = facts.jobs.get(unit.head.fields["name"] ?? "");
    if (unit.head.table !== "sysauto_script" || kind === undefined) return [];
    return jobProgramFindings(checker, version(unit), kind, includes, facts.configurationTables);
  });
}
