import { describe, expect, it } from "bun:test";
import { packJobs } from "@snagentic/core";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// The jobs a pack's modules run, with the kind each declares (ADR-0066, jobs by risk): validate
// checks each job's script against it.
const PACK: PackFixture = {
  pack: { id: "itsm", version: "0.21.0", requires: { snagentic: ">=2.30.0" } },
  modules: {
    ai: {
      label: "ITSM: AI",
      components: [],
      actions: [
        { "run-job": { job: "ACC action: Now Assist", kind: "settings", note: "on" } },
        { skills: { names: ["Incident summarization"] } },
      ],
    },
    problem: {
      label: "ITSM: problem",
      components: [],
      actions: [
        {
          "run-job": {
            job: "ACC backfill: approvals",
            kind: "data",
            affects: { table: "problem", query: "active=true" },
            note: "marks open problems",
          },
        },
      ],
    },
    quiet: { label: "ITSM: quiet", components: [] },
  },
  files: {},
};

describe("packJobs", () => {
  it("names every module's run-job with its kind, and a data job's table and query", async () => {
    expect(await packJobs(memoryPacks({ itsm: packFiles(PACK) }), "itsm")).toEqual(
      new Map([
        ["ACC action: Now Assist", { kind: "settings" }],
        ["ACC backfill: approvals", { kind: "data", table: "problem", query: "active=true" }],
      ]),
    );
  });

  it("refuses a pack it cannot find", async () => {
    await expect(packJobs(memoryPacks({ itsm: packFiles(PACK) }), "csdm")).rejects.toMatchObject({
      code: "pack-not-found",
    });
  });
});
