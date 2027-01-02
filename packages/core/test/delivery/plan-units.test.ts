import { describe, expect, it } from "bun:test";
import {
  computeUnitPlan,
  deletionFor,
  type LedgerEntry,
  unitDigest,
  unitPlanId,
  withEntries,
} from "@snagentic/core";
import { governanceOf, unitOf } from "../support/fake-governance";
import {
  QUERY,
  SCOPE_ID,
  SI_ID,
  SI_UNIT,
  saveOnInstance,
  scriptInclude,
  unitSetup,
  VERSION,
} from "./unit-fixture";

describe("plan on built units (ADR-0031, ADR-0033)", () => {
  it("has nothing to push when source and instance still agree", async () => {
    const { deps } = unitSetup();
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toEqual([]);
    expect(plan.problems).toEqual([]);
    expect(plan.ready).toBe(false);
  });

  it("loads an edited unit into the scope's update set, naming what changes", async () => {
    const { deps } = unitSetup({ source: "Edited in source." });
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([
      {
        project: "source/x_app",
        scope: "x_app",
        scopeId: SCOPE_ID,
        updateName: SI_UNIT,
        operation: "load",
        changes: ["sys_script_include.description"],
        ledger: VERSION,
        version: VERSION,
      },
    ]);
    expect(plan.updateSets).toEqual(["snagentic: feature/p1", "snagentic: feature/p1 [x_app]"]);
    expect(plan.ready).toBe(true);
    expect((await computeUnitPlan(deps, QUERY)).plan.planId).toBe(plan.planId);
  });

  it("refuses a unit someone changed on the instance since it agreed with source", async () => {
    const { deps, tables } = unitSetup({ source: "Edited in source." });
    saveOnInstance(tables, { description: "Edited there.", sys_mod_count: "2" });
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toEqual([]);
    expect(plan.problems).toMatchObject([{ updateName: SI_UNIT, kind: "drift" }]);
    expect(plan.ready).toBe(false);
  });

  it("refuses to overwrite a unit this branch never adopted", async () => {
    const { deps } = unitSetup({ source: "Edited in source.", ledger: null });
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.problems).toMatchObject([{ updateName: SI_UNIT, kind: "not-adopted" }]);
  });

  it("creates a unit the instance does not hold", async () => {
    const { deps, builds, project } = unitSetup();
    const created = scriptInclude("New.", "b".repeat(32));
    builds.set(project.path, [...(builds.get(project.path) ?? []), created]);
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([
      { updateName: created.updateName, operation: "create", version: null },
    ]);
    expect(plan.ready).toBe(true);
  });

  // Only a unit whose build moved is read (ADR-0033 item 4), as on pdi2 when a plugin activation
  // removed related-list entries a module had just pointed at the plugin's container.
  it("creates again an edited unit deleted on the instance since it agreed, naming the version it had", async () => {
    const { deps, tables } = unitSetup({ source: "Edited in source." });
    tables["sys_script_include"] = [];
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([
      { updateName: SI_UNIT, operation: "create", ledger: VERSION, version: null },
    ]);
    expect(plan.problems).toEqual([]);
    expect(plan.ready).toBe(true);
  });

  it("forgets a removed definition whose record is gone from the instance too", async () => {
    const { deps, builds, project, tables } = unitSetup();
    builds.set(project.path, []);
    tables["sys_script_include"] = [];
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([
      { updateName: SI_UNIT, operation: "forget", table: "sys_script_include", sysId: SI_ID },
    ]);
    expect(plan.problems).toEqual([]);
    expect(plan.ready).toBe(true);
  });

  it("keeps refusing a removed definition when the instance cannot say whether it holds the record", async () => {
    const { deps, builds, project } = unitSetup();
    builds.set(project.path, []);
    const reader = {
      ...deps.reader,
      query: async () => {
        throw new Error("no read access");
      },
    };
    const { plan } = await computeUnitPlan({ ...deps, reader }, QUERY);
    expect(plan.units).toEqual([]);
    expect(plan.problems).toMatchObject([{ updateName: SI_UNIT, kind: "removed" }]);
  });

  it("refuses a definition removed with no Now.del: the instance would keep it", async () => {
    const { deps, builds, project } = unitSetup();
    builds.set(project.path, []);
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.problems).toMatchObject([{ updateName: SI_UNIT, kind: "removed" }]);
  });

  it("releases a removed definition of a record a plugin ships: the record stays, the ledger lets go", async () => {
    const { deps, builds, project, tables } = unitSetup();
    builds.set(project.path, []);
    const [row] = tables["sys_script_include"] ?? [];
    tables["sys_script_include"] = [{ ...row, sys_package: "b".repeat(32) }];
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "forget" }]);
    expect(plan.problems).toEqual([]);
  });

  // pdi2, 2026-10-30: a module in the MIM scope stopped restating MIM's own group property. The
  // record's package is the project's scope, but its first version came with the store app.
  it("releases a removed definition of a record shipped into the project's own scope", async () => {
    for (const sourceTable of ["sys_store_app", "sys_plugins", "sys_upgrade_history"]) {
      const { deps, builds, project, tables } = unitSetup();
      builds.set(project.path, []);
      const [row] = tables["sys_script_include"] ?? [];
      tables["sys_script_include"] = [{ ...row, sys_package: SCOPE_ID }];
      tables["sys_update_version"] = [
        { sys_id: "v1", name: SI_UNIT, source_table: sourceTable },
        { sys_id: "v2", name: SI_UNIT, source_table: "sys_update_set" },
      ];
      const { plan } = await computeUnitPlan(deps, QUERY);
      expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "forget" }]);
      expect(plan.problems).toEqual([]);
    }
  });

  it("keeps refusing a removed definition in the project's scope whose versions all came from update sets", async () => {
    const { deps, builds, project, tables } = unitSetup();
    builds.set(project.path, []);
    const [row] = tables["sys_script_include"] ?? [];
    tables["sys_script_include"] = [{ ...row, sys_package: SCOPE_ID }];
    tables["sys_update_version"] = [
      { sys_id: "v1", name: SI_UNIT, source_table: "sys_update_set" },
    ];
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.problems).toMatchObject([{ updateName: SI_UNIT, kind: "removed" }]);
  });

  it("keeps refusing a removed definition in the project's scope when its versions cannot be read", async () => {
    const { deps, builds, project, tables } = unitSetup();
    builds.set(project.path, []);
    const [row] = tables["sys_script_include"] ?? [];
    tables["sys_script_include"] = [{ ...row, sys_package: SCOPE_ID }];
    const reader = {
      ...deps.reader,
      query: async (...args: Parameters<typeof deps.reader.query>) => {
        if (String(args[0].table) === "sys_update_version") throw new Error("no read access");
        return deps.reader.query(...args);
      },
    };
    const { plan } = await computeUnitPlan({ ...deps, reader }, QUERY);
    expect(plan.problems).toMatchObject([{ updateName: SI_UNIT, kind: "removed" }]);
  });

  it("keeps refusing a removed definition of a record the project made", async () => {
    for (const sysPackage of ["global", SCOPE_ID]) {
      const { deps, builds, project, tables } = unitSetup();
      builds.set(project.path, []);
      const [row] = tables["sys_script_include"] ?? [];
      tables["sys_script_include"] = [{ ...row, sys_package: sysPackage }];
      const { plan } = await computeUnitPlan(deps, QUERY);
      expect(plan.problems).toMatchObject([{ updateName: SI_UNIT, kind: "removed" }]);
    }
  });

  // pdi3, 2026-11-02: a PDI wiped after an earlier install. The workspace's ledger still held
  // the retired table's dictionary entries and labels, named by their keys, not by a sys_id.
  describe("a removed definition named by its keys", () => {
    const FIELD = "sys_dictionary_x_app_task_u_status";
    const LABEL = "sys_documentation_x_app_task_u_status_en";

    function keyedSetup() {
      const setup = unitSetup();
      const { authoring, project, builds } = setup;
      builds.set(project.path, []);
      const entry: LedgerEntry = { build: "b".repeat(32), instance: VERSION, losses: [] };
      const entries = new Map([
        [SI_UNIT, entry],
        [FIELD, entry],
        [LABEL, entry],
      ]);
      authoring.ledgers.set(project.path, withEntries(new Map(), "dev", entries));
      setup.tables["sys_script_include"] = [];
      return setup;
    }

    const field = (extra: Record<string, string> = {}) => ({
      sys_id: "c".repeat(32),
      sys_class_name: "sys_dictionary",
      sys_update_name: FIELD,
      sys_package: "global",
      name: "x_app_task",
      element: "u_status",
      ...extra,
    });

    it("forgets it when the instance no longer holds the record", async () => {
      const { deps } = keyedSetup();
      const { plan } = await computeUnitPlan(deps, QUERY);
      expect(plan.problems).toEqual([]);
      expect(plan.units).toMatchObject([
        { updateName: SI_UNIT, operation: "forget" },
        { updateName: FIELD, operation: "forget", table: "sys_dictionary" },
        { updateName: LABEL, operation: "forget", table: "sys_documentation" },
      ]);
      expect(plan.ready).toBe(true);
    });

    it("finds the record by its update name, on the table the name starts with", async () => {
      const { deps, fake } = keyedSetup();
      await computeUnitPlan(deps, QUERY);
      expect(fake.queries).toContainEqual(
        expect.objectContaining({
          table: "sys_dictionary",
          query: `sys_update_nameIN${FIELD}^ORDERBYsys_id`,
        }),
      );
    });

    it("keeps refusing it while the instance still holds the record", async () => {
      const { deps, tables } = keyedSetup();
      tables["sys_dictionary"] = [field()];
      const { plan } = await computeUnitPlan(deps, QUERY);
      expect(plan.problems).toMatchObject([{ updateName: FIELD, kind: "removed" }]);
      expect(plan.ready).toBe(false);
    });

    it("releases it when a plugin ships the record", async () => {
      const { deps, tables } = keyedSetup();
      tables["sys_dictionary"] = [field({ sys_package: "b".repeat(32) })];
      const { plan } = await computeUnitPlan(deps, QUERY);
      expect(plan.problems).toEqual([]);
      expect(plan.units).toContainEqual(
        expect.objectContaining({ updateName: FIELD, operation: "forget" }),
      );
    });

    it("keeps refusing it when the instance cannot say whether it holds the record", async () => {
      const { deps } = keyedSetup();
      const reader = {
        ...deps.reader,
        query: async (...args: Parameters<typeof deps.reader.query>) => {
          if (String(args[0].table) === "sys_dictionary") throw new Error("no read access");
          return deps.reader.query(...args);
        },
      };
      const { plan } = await computeUnitPlan({ ...deps, reader }, QUERY);
      expect(plan.problems).toMatchObject([{ updateName: FIELD, kind: "removed" }]);
    });

    // everis2, 2026-11-08: a choice list's update name starts with sys_choice_, but the record is
    // the list's header in sys_choice_set. The retired table's choice list stopped the plan after
    // the table was deleted.
    describe("a removed choice list", () => {
      const CHOICES = "sys_choice_x_app_task_u_status";

      function choiceSetup() {
        const setup = keyedSetup();
        const entry: LedgerEntry = { build: "b".repeat(32), instance: VERSION, losses: [] };
        setup.authoring.ledgers.set(
          setup.project.path,
          withEntries(new Map(), "dev", new Map([[CHOICES, entry]])),
        );
        return setup;
      }

      it("forgets it when the instance no longer holds the list", async () => {
        const { deps } = choiceSetup();
        const { plan } = await computeUnitPlan(deps, QUERY);
        expect(plan.problems).toEqual([]);
        expect(plan.units).toMatchObject([
          { updateName: CHOICES, operation: "forget", table: "sys_choice_set" },
        ]);
      });

      it("finds the list's header by its update name", async () => {
        const { deps, fake } = choiceSetup();
        await computeUnitPlan(deps, QUERY);
        expect(fake.queries).toContainEqual(
          expect.objectContaining({
            table: "sys_choice_set",
            query: `sys_update_nameIN${CHOICES}^ORDERBYsys_id`,
          }),
        );
      });

      it("keeps refusing it while the instance still holds the list", async () => {
        const { deps, tables } = choiceSetup();
        tables["sys_choice_set"] = [
          {
            sys_id: "d".repeat(32),
            sys_update_name: CHOICES,
            sys_package: "global",
            name: "x_app_task",
            element: "u_status",
          },
        ];
        const { plan } = await computeUnitPlan(deps, QUERY);
        expect(plan.problems).toMatchObject([{ updateName: CHOICES, kind: "removed" }]);
      });
    });

    it("keeps refusing a removed unit whose table it cannot tell from the name", async () => {
      const { deps, authoring, project } = keyedSetup();
      const entry: LedgerEntry = { build: "b".repeat(32), instance: VERSION, losses: [] };
      authoring.ledgers.set(
        project.path,
        withEntries(new Map(), "dev", new Map([["x_unknown_thing", entry]])),
      );
      const { plan } = await computeUnitPlan(deps, QUERY);
      expect(plan.problems).toMatchObject([{ updateName: "x_unknown_thing", kind: "removed" }]);
    });
  });

  it("names the Now.del that deletes a removed definition (B2)", async () => {
    const { deps, builds, project } = unitSetup();
    builds.set(project.path, []);
    const { plan } = await computeUnitPlan(deps, QUERY);
    const id = SI_UNIT.slice(-32);
    expect(plan.problems[0]?.reason).toContain(`Now.del('sys_script_include', '${id}')`);
  });

  it("records a unit the instance already holds as built, without loading it", async () => {
    const { deps } = unitSetup({ source: "Same on both.", instance: "Same on both." });
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "record" }]);
  });

  it("refuses to plan while source has changes not committed", async () => {
    const { deps, state } = unitSetup({ source: "Edited in source." });
    state.uncommittedSource = ["source/x_app/src/fluent/si.now.ts"];
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.problems).toMatchObject([
      { kind: "build", reason: expect.stringContaining("commit the source") },
    ]);
    expect(plan.ready).toBe(false);
  });

  it("gives another plan id once the instance saves the unit", async () => {
    const { deps, tables } = unitSetup({ source: "Edited in source." });
    const first = (await computeUnitPlan(deps, QUERY)).plan.planId;
    saveOnInstance(tables, { sys_updated_on: "2026-10-16 09:00:00" });
    expect((await computeUnitPlan(deps, QUERY)).plan.planId).not.toBe(first);
    expect(unitDigest(scriptInclude("x"))).toHaveLength(32);
  });
});

describe("unitPlanId", () => {
  it("changes with the gate's blocking and waived findings", () => {
    const finding = {
      ruleId: "SN-SEC-001",
      severity: "block" as const,
      path: "p",
      line: 1,
      message: "m",
    };
    const gate = { passed: true, blocking: [], waived: [], warnings: 0, waiverProblems: [] };
    const blocked = { ...gate, passed: false, blocking: [finding] };
    const waived = { ...gate, waived: [{ ...finding, reason: "r", approver: "pat" }] };
    const ids = new Set([unitPlanId([], gate), unitPlanId([], blocked), unitPlanId([], waived)]);
    expect(ids.size).toBe(3);
  });
});

// A removed child of a typed array (a UI action's role) is its own unit: the SDK emits no
// deletion, so the plan names the line that deletes it (spec 009 B2).
describe("deletionFor", () => {
  const id = "0123456789abcdef0123456789abcdef";

  it("names the table and sys_id of a record unit", () => {
    expect(deletionFor(`sys_ui_action_role_${id}`)).toBe(`Now.del('sys_ui_action_role', '${id}')`);
  });

  it("names nothing for a unit named by its keys", () => {
    expect(deletionFor("sys_dictionary_x_app_task_u_status")).toBeNull();
  });
});

// Decision D (2026-10-17): the gate judges what the change introduced since the project last
// agreed with the instance (its ledger commit), so adopted code doesn't block unrelated pushes.
describe("plan's gate on adopted code", () => {
  const legacy = unitOf("sys_script_include", {
    description: "Baseline helper",
    script: "eval(a); /*SN-SEC-001*/",
  });

  it("doesn't block on what an adopted project already held", async () => {
    const { deps, project } = unitSetup();
    const governance = governanceOf({
      [project.path]: { now: [legacy], base: null, at: { adopted: [legacy] } },
    });
    const workspace = { ...deps.authoring.workspace, ledgerCommit: async () => "adopted" };
    const { plan } = await computeUnitPlan(
      { ...deps, governance, authoring: { ...deps.authoring, workspace } },
      QUERY,
    );
    expect(plan.gate.passed).toBe(true);
  });

  it("blocks a project never pushed even when its source was committed before the base", async () => {
    // A workspace with no pull judges from HEAD, where committed source is already there.
    const { deps, project, builds } = unitSetup({ ledger: null });
    builds.set(project.path, [scriptInclude("New.", "b".repeat(32))]);
    const governance = governanceOf({
      [project.path]: { now: [legacy], base: [legacy], unchanged: true },
    });
    const workspace = { ...deps.authoring.workspace, ledgerCommit: async () => null };
    const { plan } = await computeUnitPlan(
      { ...deps, governance, authoring: { ...deps.authoring, workspace } },
      QUERY,
    );
    expect(plan.units.map((u) => u.operation)).toEqual(["create"]);
    expect(plan.gate.passed).toBe(false);
    expect(plan.ready).toBe(false);
  });

  it("judges a pushed project from its ledger even when the change since the base left it", async () => {
    const { deps, project } = unitSetup({ source: "Edited in source." });
    const governance = governanceOf({
      [project.path]: { now: [legacy], base: [legacy], unchanged: true, at: { pushed: [] } },
    });
    const workspace = { ...deps.authoring.workspace, ledgerCommit: async () => "pushed" };
    const { plan } = await computeUnitPlan(
      { ...deps, governance, authoring: { ...deps.authoring, workspace } },
      QUERY,
    );
    expect(plan.units.map((u) => u.operation)).toEqual(["load"]);
    expect(plan.gate.passed).toBe(false);
  });

  it("still blocks a project with no ledger on everything it holds", async () => {
    const { deps, project } = unitSetup();
    const governance = governanceOf({ [project.path]: { now: [legacy], base: null } });
    const { plan } = await computeUnitPlan({ ...deps, governance }, QUERY);
    expect(plan.gate.passed).toBe(false);
  });
});
