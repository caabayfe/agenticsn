import { describe, expect, it } from "bun:test";
import { changedRecords } from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";
import { memoryWorkspace } from "../support/memory-authoring";

const RULE = "a".repeat(32);
const OTHER = "b".repeat(32);
const signal = new AbortController().signal;

function setup(updates: readonly string[]) {
  const row = (sysId: string) => ({
    sys_id: sysId,
    sys_update_name: `sys_script_${sysId}`,
    sys_updated_on: "2026-01-01 00:00:00",
  });
  const fake = fakeInstance({
    sys_script: [row(RULE), row(OTHER)],
    sys_update_xml: updates.map((id, i) => ({
      sys_id: String(i).padStart(32, "0"),
      name: `sys_script_${id}`,
    })),
  });
  const { workspace, ledgers, add } = memoryWorkspace();
  const project = add("global", "global");
  return { deps: { reader: fake.reader, workspace, signal }, ledgers, project };
}

const target = (sysId: string) => ({ table: "sys_script", sysId });

describe("the shipped records someone changed", () => {
  it("names those with a customer update, and not the untouched or absent ones", async () => {
    const { deps } = setup([RULE]);
    const asked = [target(RULE), target(OTHER), target("c".repeat(32))];
    expect(await changedRecords(deps, "pdi", asked)).toEqual([target(RULE)]);
  });

  it("leaves out a record this branch owns: the update is its own delivery", async () => {
    const { deps, ledgers, project } = setup([RULE]);
    const entry = { build: "", instance: "0|", losses: [] };
    ledgers.set(project.path, new Map([["pdi", new Map([[`sys_script_${RULE}`, entry]])]]));
    expect(await changedRecords(deps, "pdi", [target(RULE)])).toEqual([]);
    expect(await changedRecords(deps, "other", [target(RULE)])).toEqual([target(RULE)]);
  });

  it("asks the instance nothing for no records", async () => {
    const { deps } = setup([RULE]);
    expect(await changedRecords(deps, "pdi", [])).toEqual([]);
  });
});
