import { expect, it } from "bun:test";
import { type BuiltUnit, computeUnitPlan, unitDigest, withEntries } from "@snagentic/core";
import { QUERY, unitSetup } from "./unit-fixture";

// pdi15, 2026-12-04: a ledger written before 2.27.0 holds a step's new build digest while the
// instance still runs the old script. The plan reads the step again and loads it.

const STEP = "2e97b5d5ed5def008866f4fd66ed1406";
const NAME = `sys_atf_step_${STEP}`;
const SCRIPT = "989d9e235324220002c6435723dc3484";
const HEAD = { sys_id: STEP, active: "true", test: "d".repeat(32) };
const row = (sysId: string, value: string) => ({
  sys_id: sysId,
  document: "sys_atf_step",
  document_key: STEP,
  variable: SCRIPT,
  value,
});
const STEP_UNIT: BuiltUnit = {
  updateName: NAME,
  file: `${NAME}.xml`,
  head: {
    table: "sys_atf_step",
    sysId: STEP,
    action: "INSERT_OR_UPDATE",
    fields: HEAD,
    referenceNames: {},
  },
  children: [
    {
      table: "sys_variable_value",
      sysId: "",
      action: "INSERT_OR_UPDATE",
      fields: {},
      referenceNames: {},
    },
    {
      table: "sys_variable_value",
      sysId: "a".repeat(32),
      action: "INSERT_OR_UPDATE",
      fields: row("a".repeat(32), "new();"),
      referenceNames: {},
    },
  ],
};

it("loads a step whose script never reached the instance though the ledger holds its build", async () => {
  const s = unitSetup();
  s.builds.get(s.project.path)?.push(STEP_UNIT);
  const ledger = s.authoring.ledgers.get(s.project.path) ?? new Map();
  s.authoring.ledgers.set(
    s.project.path,
    withEntries(
      ledger,
      "dev",
      new Map([
        [NAME, { build: unitDigest(STEP_UNIT), instance: "0|2026-11-28 22:08:48", losses: [] }],
      ]),
    ),
  );
  s.tables["sys_atf_step"] = [
    { ...HEAD, sys_mod_count: "0", sys_updated_on: "2026-11-28 22:08:48" },
  ];
  s.tables["sys_variable_value"] = [
    { ...row("b".repeat(32), "old();"), sys_mod_count: "0", sys_updated_on: "2026-11-28 22:08:49" },
  ];
  const { plan } = await computeUnitPlan(s.deps, QUERY);
  expect(plan.problems).toEqual([]);
  expect(plan.units.map((u) => [u.updateName, u.operation])).toEqual([[NAME, "load"]]);
});
