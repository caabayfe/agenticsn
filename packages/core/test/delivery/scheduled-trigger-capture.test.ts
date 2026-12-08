import { describe, expect, it } from "bun:test";
import { type BuiltUnit, capturedContentDifferences, type UnitRecord } from "@snagentic/core";
import { flowUnit } from "./flow-fixture";

// The runtime rows pdi15 created when it published the daily flow 'ACC problem: did the fix
// hold, daily' (2026-12-08), and captured with it: the timer trigger is the flow's remote
// trigger, and its scheduled job names that trigger.
const REMOTE = "676c5fd993455b1404d5b70b6aba10f2";
const row = (table: string, sysId: string, fields: Record<string, string>): UnitRecord => ({
  table,
  sysId,
  action: "INSERT_OR_UPDATE",
  fields: { sys_id: sysId, ...fields },
  referenceNames: {},
});
const timer = row("sys_flow_timer_trigger", REMOTE, {
  active: "true",
  timer_type: "11",
  trigger_definition: "89142dc0c32222002841b63b12d3ae8a",
});
const job = row("sys_flow_trigger_auto_script", "236c5fd993455b1404d5b70b6aba10f3", {
  name: `Trigger:${REMOTE}`,
  trigger: REMOTE,
  run_type: "daily",
  active: "true",
});

function published(built: BuiltUnit, rows: readonly UnitRecord[], remote = REMOTE): BuiltUnit {
  const head = { ...built.head, fields: { ...built.head.fields, remote_trigger_id: remote } };
  return { ...built, head, children: [...built.children, ...rows] };
}

describe("a scheduled flow's runtime trigger rows", () => {
  const built = flowUnit("wanted");

  it("are the platform's rows for the published flow's own trigger, not authored ones", () => {
    expect(capturedContentDifferences(built, published(built, [timer, job]))).toEqual([]);
  });

  it("still fail when they belong to another trigger or the flow names none", () => {
    const other = "0".repeat(32);
    expect(
      capturedContentDifferences(built, published(built, [{ ...timer, sysId: other }])),
    ).toEqual(["sys_flow_timer_trigger rows (not in the build)"]);
    expect(
      capturedContentDifferences(
        built,
        published(built, [{ ...job, fields: { ...job.fields, trigger: other } }]),
      ),
    ).toEqual(["sys_flow_trigger_auto_script rows (not in the build)"]);
    const { trigger: _trigger, ...orphan } = job.fields;
    expect(
      capturedContentDifferences(built, published(built, [{ ...job, fields: orphan }], "")),
    ).toEqual(["sys_flow_trigger_auto_script rows (not in the build)"]);
  });
});
