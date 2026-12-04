import { describe, expect, it } from "bun:test";
import { capturedContentDifferences, compareUnit, planUnit } from "@snagentic/core";
import { copy, record, unit } from "./units";

// An ATF step's script is not a field of the step: the SDK writes the step's inputs as
// sys_variable_value rows inside the step's update, after an instruction that deletes the old
// ones (SDK 4.14, pdi15 2026-12-04). A change to the script alone must reach the instance.

const STEP = "2e97b5d5ed5def008866f4fd66ed1406";
const JASMINE = "42f2564b73031300440211d8faf6a777";
const SCRIPT = "989d9e235324220002c6435723dc3484";
const VERSION = "0|2026-11-28 22:08:48|rows:2:0123456789abcdef";

const HEAD = {
  sys_id: STEP,
  sys_scope: "global",
  active: "true",
  order: "1",
  step_config: "41de4a935332120028bc29cac2dc349a",
  test: "d00532bab53090e430c52feeccf24d2e",
};

const input = (sysId: string, variable: string, value: string, order: string) => ({
  sys_id: sysId,
  document: "sys_atf_step",
  document_key: STEP,
  value,
  variable,
  order,
  sys_scope: "global",
});

// The step as the SDK builds it: the head, the delete instruction, then one row per input.
const builtStep = (script: string) =>
  unit(`sys_atf_step_${STEP}`, record("sys_atf_step", STEP, HEAD), [
    record("sys_variable_value", "", {}),
    record("sys_variable_value", "a".repeat(32), {
      ...input("a".repeat(32), JASMINE, "3.1", "100"),
      sys_update_name: `sys_variable_value_${"a".repeat(32)}`,
    }),
    record("sys_variable_value", "b".repeat(32), {
      ...input("b".repeat(32), SCRIPT, script, "200"),
      sys_update_name: `sys_variable_value_${"b".repeat(32)}`,
    }),
  ]);

// The instance's step: its rows carry sys_ids of their own.
const instanceStep = (script: string) =>
  copy(
    HEAD,
    [input("c".repeat(32), JASMINE, "3.1", "100"), input("d".repeat(32), SCRIPT, script, "200")],
    VERSION,
  );

describe("an ATF step's inputs", () => {
  it("names a step script the source changed", () => {
    expect(compareUnit(builtStep("new();"), instanceStep("old();"))).toEqual([
      expect.objectContaining({
        kind: "field",
        table: "sys_variable_value",
        field: "value",
        built: "new();",
        instance: "old();",
      }),
    ]);
  });

  it("finds nothing when every input agrees, whatever sys_ids the rows have", () => {
    expect(compareUnit(builtStep("same();"), instanceStep("same();"))).toEqual([]);
  });

  // An input taken from an earlier step's output: the SDK also writes its element mapping
  // (pdi15 incident-on-call, 2026-12-04).
  it("leaves the element mappings the SDK writes beside the inputs out of the rows", () => {
    const base = builtStep("same();");
    const mapped = {
      ...base,
      children: [
        ...base.children,
        record("sys_element_mapping", "", {}),
        record("sys_element_mapping", "e".repeat(32), {
          sys_id: "e".repeat(32),
          field: "target_record",
          id: STEP,
          value: "{{step['x'].record_id}}",
        }),
      ],
    };
    expect(compareUnit(mapped, instanceStep("same();"))).toEqual([]);
  });

  it("names an input the load would add", () => {
    const instance = copy(HEAD, [input("c".repeat(32), JASMINE, "3.1", "100")], VERSION);
    expect(compareUnit(builtStep("new();"), instance)).toEqual([
      expect.objectContaining({ kind: "rows", table: "sys_variable_value" }),
    ]);
  });

  it("loads a step whose script alone changed since the ledger agreed", () => {
    const entry = { build: "c69fe4f65d5075cf593abcd7ba14a050", instance: VERSION, losses: [] };
    expect(
      planUnit(
        builtStep("new();"),
        "f9fd99be3160c5fbb6385e128917c448",
        instanceStep("old();"),
        entry,
      ),
    ).toEqual(expect.objectContaining({ kind: "load" }));
  });
});

// Ledgers written before 2.27.0 agreed on a step's head alone: its build digest says nothing about
// the inputs, which a plan then recorded without loading (pdi15, 2026-12-04).
describe("an ATF step the ledger agreed on before its inputs were compared", () => {
  const HEAD_VERSION = "0|2026-11-28 22:08:48";
  const built = builtStep("new();");
  const digest = "f9fd99be3160c5fbb6385e128917c448";
  const before = { build: digest, instance: HEAD_VERSION, losses: [] };

  it("loads the inputs when the step was not saved since", () => {
    expect(planUnit(built, digest, instanceStep("old();"), before)).toEqual(
      expect.objectContaining({ kind: "load" }),
    );
  });

  it("only records the agreement when the inputs already hold the build", () => {
    expect(planUnit(builtStep("old();"), digest, instanceStep("old();"), before)).toEqual({
      kind: "record",
    });
  });

  it("reports drift when someone saved the step since", () => {
    const saved = { ...before, instance: "0|2026-11-20 10:00:00" };
    expect(planUnit(built, digest, instanceStep("old();"), saved)).toEqual(
      expect.objectContaining({ kind: "drift" }),
    );
  });
});

// The platform captures the step as the SDK built it: the delete instruction, then its rows with
// the platform's own fields and none of the build's scope (pdi15, 2026-12-04).
describe("a captured ATF step", () => {
  const captured = (script: string) =>
    unit(`sys_atf_step_${STEP}`, record("sys_atf_step", STEP, HEAD), [
      record("sys_variable_value", "", {}),
      ...[
        input("c".repeat(32), JASMINE, "3.1", "100"),
        input("d".repeat(32), SCRIPT, script, "200"),
      ].map(({ sys_scope: _scope, ...row }) =>
        record("sys_variable_value", row.sys_id, {
          ...row,
          sys_class_name: "sys_variable_value",
          sys_mod_count: "0",
        }),
      ),
      record("sys_element_mapping", "", {}),
    ]);

  it("agrees with the build that loaded it", () => {
    expect(capturedContentDifferences(builtStep("new();"), captured("new();"))).toEqual([]);
  });

  it("names a script the capture does not hold", () => {
    expect(capturedContentDifferences(builtStep("new();"), captured("old();"))).not.toEqual([]);
  });
});
