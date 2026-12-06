import { describe, expect, it } from "bun:test";
import type { Row } from "@snagentic/core";
import { CHANGED, pulledInstance, RULE, sid } from "../support/incremental-fixture";

const TWO = `global/sys_script/two--${sid(2)}`;

// A deletion an update set captured: what a push's update-set load leaves when it deletes a
// record, with no deletion record (pdi15, 2026-12-05: 10 of 11 such deletes had none).
const capturedDelete = (table: string, sysId: string): Row => ({
  sys_id: `u-${sysId}`,
  name: `${table}_${sysId}`,
  action: "DELETE",
  sys_created_on: CHANGED,
  sys_updated_on: CHANGED,
});

// A record the same load created: it hides the deletion from the sys_metadata count.
const created = (n: number): Row => ({
  sys_id: sid(n),
  sys_class_name: "sys_script",
  name: "Created",
  sys_scope: "global",
  sys_created_on: CHANGED,
  sys_updated_on: CHANGED,
});

describe("pullIncremental: deletions an update set captured", () => {
  it("removes a record its captured deletion names, though new records hide the lower count", async () => {
    const { incremental, tables, files } = await pulledInstance();
    tables["sys_script"] = [...(tables["sys_script"]?.slice(0, 1) ?? []), created(12)];
    tables["sys_update_xml"] = [capturedDelete("sys_script", sid(2))];
    const { summary } = await incremental();
    expect(summary.deleted).toBe(1);
    expect(summary.lostRecords).toBe(0);
    expect(summary.verification).toBeNull();
    expect(files.has(`${TWO}.yaml`)).toBe(false);
    expect(files.has(`${RULE}.yaml`)).toBe(true);
  });

  it("keeps a record the instance still holds, whatever a captured deletion says", async () => {
    const { incremental, tables, files } = await pulledInstance();
    // A retrieved update set not committed yet, or a record created again after its deletion.
    tables["sys_script"]?.push(created(12));
    tables["sys_update_xml"] = [capturedDelete("sys_script", sid(1))];
    const { summary } = await incremental();
    expect(summary.deleted).toBe(0);
    expect(files.has(`${RULE}.yaml`)).toBe(true);
  });

  it("counts a deletion once when it has both a deletion record and a captured one", async () => {
    const { incremental, tables, files } = await pulledInstance();
    tables["sys_script"] = tables["sys_script"]?.slice(0, 1) ?? [];
    tables["sys_metadata_delete"]?.push({
      sys_id: "x1",
      sys_class_name: "sys_metadata_delete",
      sys_metadata: sid(2),
      sys_created_on: CHANGED,
      sys_updated_on: CHANGED,
    });
    tables["sys_update_xml"] = [capturedDelete("sys_script", sid(2))];
    const { summary } = await incremental();
    expect(summary.deleted).toBe(1);
    expect(summary.lostRecords).toBe(0);
    expect(files.has(`${TWO}.yaml`)).toBe(false);
  });

  it("falls back to the count check when the captured updates cannot be read", async () => {
    const { incremental, tables, files, deny } = await pulledInstance();
    tables["sys_script"] = tables["sys_script"]?.slice(0, 1) ?? [];
    tables["sys_update_xml"] = [capturedDelete("sys_script", sid(2))];
    deny("sys_update_xml");
    const { summary } = await incremental();
    expect(summary.lostRecords).toBe(1);
    expect(summary.verification?.removed).toBe(1);
    expect(files.has(`${TWO}.yaml`)).toBe(false);
  });

  it("reads no captured updates when nothing changed", async () => {
    const { incremental } = await pulledInstance();
    const { queries } = await incremental();
    expect(queries.some((query) => query.table === "sys_update_xml")).toBe(false);
  });
});
