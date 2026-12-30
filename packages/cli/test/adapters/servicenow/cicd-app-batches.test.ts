import { describe, expect, it } from "bun:test";
import { CicdAppBatches } from "../../../src/adapters/servicenow/cicd-app-batches";

const LIVE = new AbortController().signal;

// Answers each call with the next result, and keeps what was sent.
function batchesWith(...results: unknown[]) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  const batches = new CicdAppBatches({
    callApi: async (method, path, _what, _signal, post) => {
      sent.push({ method, path, body: post === undefined ? null : JSON.parse(post.body) });
      return results.shift();
    },
  });
  return { batches, sent };
}

const STARTED = {
  links: { progress: { id: "p1" }, results: { id: "r1" }, rollback: { id: "r1" } },
  status: "0",
  percent_complete: 0,
};

describe("CicdAppBatches (ADR-0088)", () => {
  it("starts one batch of applications by sys_id and version, with demo data only where asked", async () => {
    const { batches, sent } = batchesWith(STARTED);
    const packages = [
      { sysId: "a", scope: "sn_a", version: "1.1.0" },
      { sysId: "b", scope: "sn_b", version: "2.0.0", demoData: true },
    ];
    expect(await batches.start("updates", packages, LIVE)).toMatchObject({
      progress: { progressId: "p1", status: "pending" },
      resultsId: "r1",
    });
    const type = "application";
    expect(sent).toEqual([
      {
        method: "POST",
        path: "/api/sn_cicd/app/batch/install",
        body: {
          name: "updates",
          packages: [
            { id: "a", type, requested_version: "1.1.0", load_demo_data: false },
            { id: "b", type, requested_version: "2.0.0", load_demo_data: true },
          ],
        },
      },
    ]);
  });

  it("refuses an answer that names no result to read", async () => {
    const { batches } = batchesWith({ ...STARTED, links: { progress: { id: "p1" } } });
    await expect(batches.start("updates", [], LIVE)).rejects.toThrow("names no batch result");
  });

  it("follows the batch by its progress id", async () => {
    const { batches, sent } = batchesWith({ ...STARTED, status: "1", percent_complete: 40 });
    expect(await batches.progress("p1", LIVE)).toMatchObject({ status: "running", percent: 40 });
    expect(sent[0]).toMatchObject({ method: "GET", path: "/api/sn_cicd/progress/p1" });
  });

  it("reads what became of each application", async () => {
    const { batches, sent } = batchesWith({
      batch_plan: { state: "Partial Install" },
      batch_items: [
        {
          id: "item-1",
          item_id: "a",
          name: "A",
          state: "Installed",
          status_message: "",
          reason: "",
        },
        { id: "item-2", item_id: "b", name: "B", state: "Failed", status_message: "Not entitled" },
        { id: "item-3", item_id: "c", name: "C", state: "Invalid", reason: "Not compatible" },
      ],
    });
    expect(await batches.results("r1", LIVE)).toEqual([
      { id: "a", state: "Installed", message: "" },
      { id: "b", state: "Failed", message: "Not entitled" },
      { id: "c", state: "Invalid", message: "Not compatible" },
    ]);
    expect(sent[0]).toMatchObject({ method: "GET", path: "/api/sn_cicd/app/batch/results/r1" });
  });

  it("does not take another answer for a result", async () => {
    const { batches } = batchesWith({ status: "1" });
    await expect(batches.results("r1", LIVE)).rejects.toThrow("lists no applications");
  });
});
