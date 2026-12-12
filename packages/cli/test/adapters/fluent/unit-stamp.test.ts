import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deletedXml, stampedXml } from "@snagentic/core";
import { builtUnitOf } from "../../../src/adapters/fluent/built-units";

// The stamp push gives each loaded unit's head record (ADR-0030 item 5), on files the embedded
// SDK built on pdi2.
const FIXTURES = join(import.meta.dir, "../../../../../tests/fixtures/sdk/units");
const NOW = new Date(Date.UTC(2026, 9, 16, 12, 30, 0));

function stamped(name: string) {
  const xml = readFileSync(join(FIXTURES, name), "utf8");
  const unit = builtUnitOf(name, xml);
  const after = builtUnitOf(name, stampedXml(xml, unit.head.table, "7", NOW));
  return { before: unit, after };
}

describe("stampedXml (ADR-0030 item 5)", () => {
  for (const name of [
    "sys_script_include_123833b4d97d48be8e9ec5ea16f27764.xml",
    "sys_choice_x_2222332_s11_e2e_status.xml",
    "sys_ui_section_6c5959ed32b6cecd7fcba3ab09bea2ca.xml",
    "sys_ui_list_x_2222332_acc_rev_revocation_null.xml",
    "sys_ui_form_sections_f67d29c0e4f7611262bd5c7ae69ce0d8.xml",
  ]) {
    it(`stamps the head record of ${name} and nothing else`, () => {
      const { before, after } = stamped(name);
      expect(after.head.fields["sys_mod_count"]).toBe("7");
      expect(after.head.fields["sys_updated_on"]).toBe("2026-10-16 12:30:00");
      const { sys_mod_count: _, sys_updated_on: __, ...rest } = after.head.fields;
      expect(rest).toEqual(before.head.fields);
      expect(after.children).toEqual(before.children);
    });
  }
});

// The SDK's delete of a scheduled job, built by SDK 4.14.3 (2026-12-05). The platform's loader
// reads `active` on a scheduled job's delete; without it the load deletes the job and answers 500
// before recording the delete (ADR-0065).
describe("deletedXml (ADR-0065)", () => {
  const JOB = "sysauto_script_b6d271b46bf24a59a66966e4d2d65973.xml";
  const job = readFileSync(join(FIXTURES, JOB), "utf8");

  it("gives a scheduled job's delete the active field the platform's loader reads", () => {
    const after = builtUnitOf(JOB, deletedXml(job, "sysauto_script"));
    expect(after.head.fields["active"]).toBe("false");
    expect(after.head.fields["sys_id"]).toBe("b6d271b46bf24a59a66966e4d2d65973");
  });

  it("does the same for every table of the scheduled job family", () => {
    const report = job.replaceAll("sysauto_script", "sysauto_report");
    expect(deletedXml(report, "sysauto_report")).toContain("<active>false</active>");
  });

  it("leaves a delete that already gives active as it is", () => {
    const given = job.replace("</sys_id>", "</sys_id>\n    <active>true</active>");
    expect(deletedXml(given, "sysauto_script")).toBe(given);
  });

  it("leaves the delete of any other table as the SDK built it", () => {
    const include = job.replaceAll("sysauto_script", "sys_script_include");
    expect(deletedXml(include, "sys_script_include")).toBe(include);
  });
});
