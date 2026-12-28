import { describe, expect, it } from "bun:test";
import { parseManifest } from "@snagentic/core";

// A module's `settings`: the ServiceNow settings it needs that name one record, set by the
// install from the client's data or a default (ADR-0064).
const PACK = { id: "itsm", version: "1.0.0", requires: { snagentic: ">=2.29.0" } };
const withModules = (modules: Record<string, unknown>) => ({ ...PACK, modules });
const problems = (document: unknown): readonly string[] => {
  const outcome = parseManifest(document);
  return outcome.ok ? [] : outcome.problems;
};

const GROUP = {
  property: "sn_major_inc_mgmt.major_incident_management_group",
  table: "sys_user_group",
  by: "name",
  default: "ITSM - Major Incident Management",
  note: "the group major incident candidates go to",
};
const TASK_KB = {
  property: "glide.knowman.task_kb",
  table: "kb_knowledge_base",
  by: "title",
  default: "IT Self-Help",
  shipped: ["dfc19531bf2021003f07e2c1ac0739ab"],
  note: "the knowledge base knowledge from incidents goes to",
};

describe("a module's settings (ADR-0064)", () => {
  it("reads each setting, with its default and the values ServiceNow ships", () => {
    const outcome = parseManifest(
      withModules({ major: { settings: [GROUP] }, knowledge: { settings: [TASK_KB] }, plain: {} }),
    );
    if (!outcome.ok) throw new Error(outcome.problems.join("; "));
    const [knowledge, major, plain] = outcome.manifest.capabilities;
    expect(major?.settings).toEqual([{ ...GROUP, shipped: [] }]);
    expect(knowledge?.settings).toEqual([TASK_KB]);
    expect(plain).not.toHaveProperty("settings");
  });

  it("reads a setting without a default: the client's data names its record", () => {
    const { default: _, ...noDefault } = GROUP;
    const outcome = parseManifest(withModules({ major: { settings: [noDefault] } }));
    expect(outcome.ok && outcome.manifest.capabilities[0]?.settings).toEqual([
      { ...noDefault, shipped: [] },
    ]);
  });

  it("refuses settings that are not a list of whole entries", () => {
    expect(
      problems(
        withModules({
          a: { settings: "glide.knowman.task_kb" },
          b: { settings: [{ ...GROUP, property: "" }, "x"] },
          c: { settings: [{ ...GROUP, table: "Groups" }] },
          d: { settings: [{ ...GROUP, by: "" }] },
          e: { settings: [{ ...GROUP, note: " " }] },
          f: { settings: [{ ...TASK_KB, shipped: ["Knowledge"] }] },
          g: { settings: [{ ...TASK_KB, shipped: "dfc19531bf2021003f07e2c1ac0739ab" }] },
          h: { settings: [{ ...GROUP, default: "A^ORname=B" }] },
        }),
      ),
    ).toEqual([
      "module a: settings is a list of { property, table, by, default, shipped, own, note }",
      "module b: setting 1 needs property, the system property it sets",
      "module b: setting 2 needs property, the system property it sets",
      "module c: setting 1 needs table, the table of the record it names",
      "module d: setting 1 needs by, the field that finds that record",
      "module e: setting 1 needs note, what the setting does",
      "module f: setting 1 shipped is a list of sys_ids (32 lowercase hexadecimal characters)",
      "module g: setting 1 shipped is a list of sys_ids (32 lowercase hexadecimal characters)",
      "module h: setting 1 default cannot hold ^",
    ]);
  });

  it("refuses a property the pack names twice, in one module or in two", () => {
    expect(
      problems(
        withModules({
          a: { settings: [GROUP] },
          b: { settings: [{ ...GROUP, default: "Other" }] },
          c: { settings: [TASK_KB, TASK_KB] },
        }),
      ),
    ).toEqual([
      `module b: setting ${GROUP.property} is named by a too`,
      `module c: names setting ${TASK_KB.property} twice`,
    ]);
  });
});
