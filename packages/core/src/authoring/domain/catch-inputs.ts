import type { Fields } from "../../metadata/domain/unit";
import { emptyParameterMetadata, PARAMETER_DESCRIPTOR_KEYS } from "./compiled-variable-defaults";

// The SDK builds a Catch with no inputs; publication adds its two optional ones (pdi15,
// 2026-12-27): Error Status, the platform's Action Status object with every field empty, and
// the switch that says the Catch is on.
const STATUS = "__status__";
const STATUS_OBJECT = "FDACTIONSTATUS";
const FIELD_TYPES: Readonly<Record<string, string>> = { code: "Integer", message: "String" };
const NAMES = Object.keys(FIELD_TYPES);

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const onlyKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

const inactive = (value: Record<string, unknown>) =>
  value["scriptActive"] === false &&
  (value["script"] === undefined ||
    (object(value["script"]) && Object.keys(value["script"]).length === 0));

function emptyField(value: unknown): boolean {
  if (!object(value) || !onlyKeys(value, ["$cv"]) || !object(value["$cv"])) return false;
  const held = value["$cv"];
  return onlyKeys(held, ["$c", "$v"]) && held["$c"] === "java.lang.String" && held["$v"] === "";
}

function statusTypes(schema: unknown): boolean {
  if (!object(schema)) return false;
  const types = `FlowDesigner:${STATUS_OBJECT}`;
  const fields = schema[types];
  if (!onlyKeys(schema, [types, `${types}.$type_facets`]) || !object(fields)) return false;
  return (
    onlyKeys(fields, [...NAMES, ...NAMES.map((name) => `${name}.$field_facets`)]) &&
    NAMES.every((name) => fields[name] === FIELD_TYPES[name])
  );
}

function emptyStatus(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const status: unknown = JSON.parse(value);
    if (
      !object(status) ||
      !onlyKeys(status, ["version", "complexObject", "complexObjectSchema", "serializationFormat"])
    )
      return false;
    const fields = status["complexObject"];
    return (
      status["version"] === "1.0" &&
      status["serializationFormat"] === "JSON" &&
      object(fields) &&
      onlyKeys(fields, NAMES) &&
      Object.values(fields).every(emptyField) &&
      statusTypes(status["complexObjectSchema"])
    );
  } catch {
    return false;
  }
}

function emptyDescriptor(value: unknown, name: string): boolean {
  return (
    object(value) &&
    value["name"] === name &&
    value["type"] === FIELD_TYPES[name]?.toLowerCase() &&
    value["value"] === "" &&
    value["displayValue"] === "" &&
    value["defaultValue"] === "" &&
    inactive(value) &&
    Array.isArray(value["children"]) &&
    value["children"].length === 0
  );
}

const emptyDescriptors = (value: unknown, read: (item: unknown) => unknown) =>
  Array.isArray(value) &&
  value.length === NAMES.length &&
  NAMES.every((name, index) => emptyDescriptor(read(value[index]), name));

function describedField(item: unknown): unknown {
  if (!object(item) || !onlyKeys(item, ["name", "parameter", "scriptActive"])) return undefined;
  const parameter = item["parameter"];
  return item["scriptActive"] === false && object(parameter) && parameter["name"] === item["name"]
    ? parameter
    : undefined;
}

function nativeStatus(definition: Fields): boolean {
  return (
    definition["element"] === STATUS &&
    definition["mandatory"] === "false" &&
    definition["default_value"] === "" &&
    (definition["attributes"] ?? "").split(",").includes(`co_type_name=${STATUS_OBJECT}`)
  );
}

function statusParameter(value: unknown, definition: Fields): boolean {
  return (
    object(value) &&
    value["id"] === definition["sys_id"] &&
    value["name"] === STATUS &&
    value["type"] === "object" &&
    value["defaultValue"] === "" &&
    value["mandatory"] === false &&
    ["value", "displayValue", "script", "scriptActive"].every((key) => value[key] === undefined) &&
    emptyDescriptors(value["children"], (item) => item)
  );
}

const ENTRY_KEYS = [
  "flowLogicInstanceSysId",
  "id",
  "name",
  "value",
  "displayValue",
  "children",
  "parameter",
  "displayField",
  "scriptActive",
];

function emptyErrorStatus(entry: Record<string, unknown>, definition: Fields): boolean {
  return (
    nativeStatus(definition) &&
    onlyKeys(entry, ENTRY_KEYS) &&
    entry["displayValue"] === entry["value"] &&
    emptyStatus(entry["value"]) &&
    emptyDescriptors(entry["children"], describedField) &&
    statusParameter(entry["parameter"], definition)
  );
}

function switchedOn(entry: Record<string, unknown>, definition: Fields): boolean {
  const parameter = entry["parameter"];
  return (
    definition["element"] === "enabled" &&
    definition["internal_type"] === "boolean" &&
    definition["mandatory"] === "false" &&
    definition["default_value"] === "1" &&
    onlyKeys(
      entry,
      ENTRY_KEYS.filter((key) => key !== "children"),
    ) &&
    entry["value"] === "1" &&
    entry["displayValue"] === "true" &&
    object(parameter) &&
    Object.keys(parameter).every(
      (key) => PARAMETER_DESCRIPTOR_KEYS.has(key) || key === "defaultDisplayValue",
    ) &&
    emptyParameterMetadata(parameter) &&
    parameter["id"] === definition["sys_id"] &&
    parameter["name"] === definition["element"] &&
    parameter["type"] === definition["internal_type"] &&
    parameter["defaultValue"] === definition["default_value"] &&
    parameter["mandatory"] === false
  );
}

// True only for an input publication adds to the step `owner` as the instance's own definition
// describes it: an empty Error Status, or the switch on. A value, a script, a Catch switched
// off, another field or another owner is a difference.
export function addedCatchInput(
  entry: Record<string, unknown>,
  definition: Fields,
  owner: string,
): boolean {
  return (
    entry["name"] === definition["element"] &&
    entry["id"] === definition["sys_id"] &&
    entry["flowLogicInstanceSysId"] === owner &&
    entry["displayField"] === definition["label"] &&
    entry["scriptActive"] === false &&
    (emptyErrorStatus(entry, definition) || switchedOn(entry, definition))
  );
}
