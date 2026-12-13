import { describe, expect, it } from "bun:test";
import { fieldIssues } from "@snagentic/core";
import {
  activations,
  installations,
  missingFields,
  notesOf,
  upgrades,
} from "../../src/registry/accelerator-install-view";

// The text output groups missing platform fields by field: pdi3 lacks incident.problem_id, which
// two modules read (2026-10-24).

const check = (
  module: string,
  field: string,
  state: "present" | "missing",
  note: string | null,
) => ({
  table: "incident",
  field,
  from: "com.snc.incident",
  whenMissing: note === null ? ("stop" as const) : ("warn" as const),
  note,
  module,
  state,
});

describe("missing fields in the install's text output", () => {
  it("lists each missing field once, with every module that reads it and what it loses", () => {
    expect(
      missingFields([
        check("incident-problem", "problem_id", "missing", "linked as first reported"),
        check("major-incident", "problem_id", "missing", null),
        check("incident-core", "parent_incident", "present", null),
      ]),
    ).toEqual([
      {
        field: "incident.problem_id",
        from: "com.snc.incident",
        blocking: true,
        modules: [
          { module: "incident-problem", effect: "linked as first reported" },
          { module: "major-incident", effect: null },
        ],
      },
    ]);
  });

  it("keeps the other warnings apart, and names only the plugins it activates", () => {
    const fields = [check("incident-problem", "problem_id", "missing", "linked as first reported")];
    const warnings = [...fieldIssues(fields).warnings, "tested on australia only"];
    expect(warnings).toHaveLength(2);
    const notes = notesOf({ fields, warnings });
    expect(notes).toEqual(["tested on australia only"]);
    const component = (id: string, action: "activate" | "none") => ({
      kind: "plugin" as const,
      id,
      state: "inactive" as const,
      version: null,
      minVersion: null,
      entitlement: "licensed" as const,
      modules: ["incident-analytics"],
      action,
      reason: "",
    });
    expect(
      activations([component("com.snc.pa.premium", "activate"), component("com.snc.pa", "none")]),
    ).toEqual([{ id: "com.snc.pa.premium", modules: ["incident-analytics"] }]);
  });

  it("names the store applications it installs, with their version and demo data", () => {
    const app = (id: string, action: "install" | "none", demoData?: true) => ({
      kind: "app" as const,
      id,
      state: "available" as const,
      version: "1.0.0",
      minVersion: null,
      entitlement: "free" as const,
      modules: ["m"],
      action,
      reason: "",
      ...(demoData === undefined ? {} : { demoData }),
    });
    expect(
      installations([
        app("sn_dex", "install", true),
        app("sn_ztsd", "install"),
        app("sn_x", "none"),
      ]),
    ).toEqual([
      { id: "sn_dex", version: "1.0.0", demoData: true, modules: ["m"] },
      { id: "sn_ztsd", version: "1.0.0", demoData: false, modules: ["m"] },
    ]);
  });

  it("names the store applications it upgrades, from and to (ADR-0070)", () => {
    const app = (action: "upgrade" | "none") => ({
      kind: "app" as const,
      id: "sn_coaching",
      state: "upgradable" as const,
      version: "7.0.9",
      upgradeTo: "9.9.3",
      minVersion: "9.9.3",
      entitlement: "free" as const,
      modules: ["l1-specialist"],
      action,
      reason: "",
    });
    expect(upgrades([app("upgrade"), { ...app("none"), id: "sn_x" }])).toEqual([
      { id: "sn_coaching", from: "7.0.9", to: "9.9.3", modules: ["l1-specialist"] },
    ]);
  });
});
