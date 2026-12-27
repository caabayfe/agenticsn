import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type BuiltUnit,
  capturedContentDifferences,
  type NativeTriggerContract,
} from "@snagentic/core";
import { builtUnitOf } from "../../../src/adapters/fluent/built-units";

const root = join(
  import.meta.dir,
  "../../../../../tests/fixtures/p1-delivery/pdi15-catch-step-2026-12-27",
);
const read = (file: string) => readFileSync(join(root, file), "utf8");
const built: BuiltUnit = JSON.parse(read("built.json"));
const native: NativeTriggerContract = JSON.parse(read("native.json"));
const references = new Map<string, string>(Object.entries(JSON.parse(read("references.json"))));
const capture = builtUnitOf(`${built.updateName}.xml`, read("capture.xml"));
const CATCH = "c2facc2810e147fc97aab8836c5db9f1";

type Entry = Record<string, unknown>;

function withInputs(change: (inputs: Entry[]) => Entry[]): BuiltUnit {
  const children = capture.children.map((child) => {
    if (child.sysId !== CATCH) return child;
    const content = JSON.parse(child.fields["values"] ?? "");
    const values = JSON.stringify({ ...content, inputs: change(content.inputs) });
    return { ...child, fields: { ...child.fields, values } };
  });
  return { ...capture, children };
}

const withInput = (name: string, change: (entry: Entry) => Entry) =>
  withInputs((inputs) => inputs.map((entry) => (entry["name"] === name ? change(entry) : entry)));
const withStatus = (change: (entry: Entry) => Entry) => withInput("__status__", change);
const text = (value: unknown) => String(value);
const differences = (actual: BuiltUnit, contract = native) =>
  capturedContentDifferences(built, actual, references, [contract]);
const refused = (actual: BuiltUnit, contract = native) =>
  expect(differences(actual, contract)).toEqual([
    `sys_hub_flow_logic_instance_v2 [${CATCH}].values`,
  ]);

describe("a published flow with a Catch, captured on PDI15", () => {
  it("agrees with its build: publication only adds its empty error status and its switch, on", () => {
    expect(differences(capture)).toEqual([]);
  });

  it("refuses an error status that holds a value", () => {
    const filled = (entry: Entry) => text(entry["value"]).replace('"$v":""', '"$v":"7"');
    refused(
      withStatus((entry) => ({ ...entry, value: filled(entry), displayValue: filled(entry) })),
    );
    refused(withStatus((entry) => ({ ...entry, displayValue: "7" })));
  });

  it("refuses a Catch switched off, or a switch that is not the native one", () => {
    const off = { value: "0", displayValue: "false" };
    refused(withInput("enabled", (entry) => ({ ...entry, ...off })));
    refused(withInput("enabled", (entry) => ({ ...entry, scriptActive: true })));
    refused(withInput("enabled", (entry) => ({ ...entry, id: "0".repeat(32) })));
    const scripted = (entry: Entry) => ({ ...(entry["parameter"] as object), script: { a: "1" } });
    refused(withInput("enabled", (entry) => ({ ...entry, parameter: scripted(entry) })));
  });

  it("refuses an error status that holds a script", () => {
    refused(withStatus((entry) => ({ ...entry, scriptActive: true })));
    refused(withStatus((entry) => ({ ...entry, script: { name: "code" } })));
  });

  it("refuses a value or a script in one of its fields", () => {
    const child = (change: Entry) => (entry: Entry) => {
      const [first, ...rest] = JSON.parse(JSON.stringify(entry["children"]));
      return {
        ...entry,
        children: [{ ...first, parameter: { ...first.parameter, ...change } }, ...rest],
      };
    };
    refused(withStatus(child({ value: "7" })));
    refused(withStatus(child({ scriptActive: true })));
    refused(withStatus(child({ script: { code: "gs.info(1)" } })));
    refused(withStatus((entry) => ({ ...entry, children: [] })));
  });

  it("refuses a field the error status does not have", () => {
    const more = (entry: Entry) =>
      text(entry["value"]).replace('"complexObject":{', '"complexObject":{"extra":{},');
    refused(withStatus((entry) => ({ ...entry, value: more(entry), displayValue: more(entry) })));
    refused(withStatus((entry) => ({ ...entry, value: "{", displayValue: "{" })));
  });

  it("refuses an error status of another step, or a second one", () => {
    refused(withStatus((entry) => ({ ...entry, flowLogicInstanceSysId: "0".repeat(32) })));
    refused(withInputs((inputs) => [...inputs, ...inputs]));
  });

  it("refuses it when the instance's own definition does not say it is that optional input", () => {
    const definitions = (change: Record<string, string>): NativeTriggerContract => ({
      ...native,
      logicInputs: (native.logicInputs ?? []).map((row) =>
        row["element"] === "__status__" ? { ...row, ...change } : row,
      ),
    });
    const without = (native.logicInputs ?? []).filter((row) => row["element"] !== "__status__");
    refused(capture, { ...native, logicInputs: without });
    refused(capture, definitions({ mandatory: "true" }));
    refused(capture, definitions({ sys_id: "0".repeat(32) }));
    refused(capture, definitions({ attributes: "co_type_name=OTHER" }));
  });
});
