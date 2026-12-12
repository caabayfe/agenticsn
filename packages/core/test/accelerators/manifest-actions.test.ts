import { describe, expect, it } from "bun:test";
import { parseManifest } from "@snagentic/core";

// A module's `actions`: what the install performs on every instance that an update set cannot
// carry, from a closed catalogue of three types (ADR-0066, as amended by the spikes and by the
// split of jobs by risk).
const PACK = { id: "ai", version: "1.0.0", requires: { snagentic: ">=2.30.0" } };
const withModules = (modules: Record<string, unknown>) => ({ ...PACK, modules });
const problems = (document: unknown): readonly string[] => {
  const outcome = parseManifest(document);
  return outcome.ok ? [] : outcome.problems;
};

const NOW_ASSIST = {
  job: "ACC action: Now Assist and its panel",
  kind: "settings",
  on: ["development", "test", "production"],
  note: "Now Assist and the panel setting on",
};
const BACKFILL = {
  job: "ACC backfill: problem risk approvals",
  kind: "data",
  after: "promotion",
  on: ["development", "test", "production"],
  affects: { table: "problem", query: "active=true^approval=not requested" },
  note: "marks open problems that need approval",
};

describe("a module's platform actions (ADR-0066)", () => {
  it("reads each action in the order the module names them", () => {
    const outcome = parseManifest(
      withModules({
        enablement: {
          actions: [
            { "run-job": NOW_ASSIST },
            { skills: { names: [" Incident summarization ", "Resolution notes generation"] } },
            { assistant: { deployment: "ServiceNow Otto panel - Platform (default)" } },
          ],
        },
        review: { actions: [{ "run-job": BACKFILL }] },
        plain: {},
      }),
    );
    if (!outcome.ok) throw new Error(outcome.problems.join("; "));
    const [enablement, plain, review] = outcome.manifest.capabilities;
    expect(enablement?.actions).toEqual([
      {
        type: "run-job",
        job: NOW_ASSIST.job,
        kind: "settings",
        on: ["development", "test", "production"],
        note: NOW_ASSIST.note,
      },
      {
        type: "skills",
        names: ["Incident summarization", "Resolution notes generation"],
        on: ["development", "test", "production"],
      },
      {
        type: "assistant",
        deployment: "ServiceNow Otto panel - Platform (default)",
        on: ["development", "test", "production"],
      },
    ]);
    expect(review?.actions).toEqual([
      {
        type: "run-job",
        job: BACKFILL.job,
        kind: "data",
        after: "promotion",
        on: ["development", "test", "production"],
        affects: BACKFILL.affects,
        note: BACKFILL.note,
      },
    ]);
    expect(plain).not.toHaveProperty("actions");
  });

  it("runs a job on development and test only unless its module names production", () => {
    const outcome = parseManifest(
      withModules({
        core: {
          actions: [
            { "run-job": { job: "ACC action: refresh the suite", kind: "settings", note: "n" } },
          ],
        },
      }),
    );
    if (!outcome.ok) throw new Error(outcome.problems.join("; "));
    expect(outcome.manifest.capabilities[0]?.actions?.[0]?.on).toEqual(["development", "test"]);
  });

  it("refuses an action outside the catalogue, or an entry naming two", () => {
    expect(
      problems(
        withModules({
          a: { actions: "skills" },
          b: { actions: [{ playbook: { publish: "Advanced MI playbook" } }] },
          c: { actions: [{ skills: { names: ["x"] }, assistant: { deployment: "y" } }] },
        }),
      ),
    ).toEqual([
      "module a: actions is a list, each entry one of skills, assistant or run-job (ADR-0066)",
      "module b: action 1 must be one of skills, assistant or run-job: the catalogue is closed (ADR-0066)",
      "module c: action 1 must be one of skills, assistant or run-job: the catalogue is closed (ADR-0066)",
    ]);
  });

  it("refuses skills and an assistant that name nothing, and keys a type does not take", () => {
    expect(
      problems(
        withModules({
          a: {
            actions: [
              { skills: { names: [] } },
              { skills: { names: ["x", "x"] } },
              { skills: { names: ["a^b"] } },
            ],
          },
          b: {
            actions: [
              { assistant: {} },
              { assistant: { deployment: "y", portal: "esc" } },
              { assistant: { deployment: "y^z" } },
            ],
          },
        }),
      ),
    ).toEqual([
      "module a: action 1 (skills) needs names, the shipped skills to activate",
      "module a: action 2 (skills) names x twice",
      "module a: action 3 (skills) names cannot hold ^",
      "module b: action 1 (assistant) needs deployment, the Now Assist deployment to switch on",
      "module b: action 2 (assistant) does not take portal",
      "module b: action 3 (assistant) deployment cannot hold ^",
    ]);
  });

  it("refuses a job without a name, a note or a kind, or a name an encoded query would split", () => {
    expect(
      problems(
        withModules({
          a: {
            actions: [
              { "run-job": { kind: "settings", note: "n" } },
              { "run-job": { job: "j1", kind: "settings" } },
              { "run-job": { job: "j2", note: "n" } },
              { "run-job": { job: "j3", kind: "setup", note: "n" } },
              { "run-job": { job: "a^b", kind: "settings", note: "n" } },
            ],
          },
        }),
      ),
    ).toEqual([
      "module a: action 1 (run-job) needs job, the name of the scheduled job it runs once",
      "module a: action 2 (run-job) needs note, what running the job does",
      "module a: action 3 (run-job) needs kind: settings (it only configures) or data (it changes records)",
      "module a: action 4 (run-job) needs kind: settings (it only configures) or data (it changes records)",
      "module a: action 5 (run-job) job cannot hold a comma or ^",
    ]);
  });

  it("requires a data job to declare the records it affects, and a settings job not to", () => {
    const { affects: _, ...unscoped } = BACKFILL;
    expect(
      problems(
        withModules({
          a: {
            actions: [
              { "run-job": unscoped },
              { "run-job": { ...BACKFILL, job: "j2", affects: { table: "Problem!", query: "" } } },
              { "run-job": { ...NOW_ASSIST, affects: BACKFILL.affects } },
            ],
          },
        }),
      ),
    ).toEqual([
      "module a: action 1 (run-job) is a data job: it needs affects, the table and the encoded query of the records it changes",
      "module a: action 2 (run-job) affects needs table, a table name, and query, an encoded query",
      "module a: action 3 (run-job) is a settings job: it changes no records, so it takes no affects",
    ]);
  });

  it("refuses an instance kind it does not know, a list without development, and an unknown after", () => {
    expect(
      problems(
        withModules({
          a: {
            actions: [
              { skills: { names: ["x"], on: ["development", "uat"] } },
              { skills: { names: ["y"], on: ["test", "production"] } },
              { assistant: { deployment: "z", after: "commit" } },
            ],
          },
        }),
      ),
    ).toEqual([
      "module a: action 1 (skills) on lists development, test or production",
      "module a: action 2 (skills) on must include development: test and production repeat what a development install recorded",
      "module a: action 3 (assistant) after can only be promotion",
    ]);
  });

  it("lets one module only run each job", () => {
    const job = { job: "ACC action: request AI Search", kind: "settings", note: "n" };
    expect(
      problems(
        withModules({
          ai: { actions: [{ "run-job": job }] },
          swarming: { actions: [{ "run-job": job }] },
        }),
      ),
    ).toEqual([
      "run-job ACC action: request AI Search is named by modules ai and swarming: one module runs each job, the others depend on it",
    ]);
  });
});
