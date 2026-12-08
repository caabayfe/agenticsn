const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// The label publication gives a choice input: its parameter's choice for the value, if listed.
function choiceLabel(parameter: Record<string, unknown>, value: unknown): string | null {
  const choices = parameter["choices"];
  if (!Array.isArray(choices)) return null;
  const choice: unknown = choices.find(
    (entry: unknown) => object(entry) && entry["value"] === value,
  );
  return object(choice) && typeof choice["label"] === "string" ? choice["label"] : null;
}

// Publication replaces the SDK's duplicated value of a choice input with that choice's label
// (Look Up Records' sort, pdi15 2026-12-08). The value itself still has to agree.
function choiceDisplay(wanted: Record<string, unknown>, held: Record<string, unknown>): boolean {
  return (
    typeof wanted["value"] === "string" &&
    wanted["value"] === held["value"] &&
    wanted["displayValue"] === wanted["value"] &&
    object(held["parameter"]) &&
    held["displayValue"] === choiceLabel(held["parameter"], held["value"])
  );
}

// A reference or document ID by sys_id or pill, captioned by publication (or left blank).
function referenceDisplay(
  type: unknown,
  wanted: Record<string, unknown>,
  held: Record<string, unknown>,
  allowCaption: boolean,
): boolean {
  return (
    ["reference", "document_id"].includes(String(type)) &&
    typeof wanted["value"] === "string" &&
    (/^[a-f0-9]{32}$/.test(wanted["value"]) || /^\{\{[^{}]+\}\}$/.test(wanted["value"])) &&
    wanted["value"] === held["value"] &&
    (wanted["displayValue"] === "" || wanted["displayValue"] === wanted["value"]) &&
    typeof held["displayValue"] === "string" &&
    (allowCaption || held["displayValue"] === "")
  );
}

export function normalizeScalarInput(
  wanted: unknown,
  held: unknown,
  allowReferenceCaption = true,
): unknown {
  if (
    !object(wanted) ||
    !object(held) ||
    !object(wanted["parameter"]) ||
    !object(held["parameter"]) ||
    wanted["parameter"]["type"] !== held["parameter"]["type"] ||
    wanted["name"] !== held["name"]
  )
    return held;
  const type = wanted["parameter"]["type"];
  const normalized = { ...held };
  if (type === "integer") {
    for (const field of ["value", "displayValue"]) {
      const value = wanted[field];
      if (typeof value === "number" && Number.isSafeInteger(value) && held[field] === String(value))
        normalized[field] = value;
    }
  }
  if (
    (type === "choice" && choiceDisplay(wanted, held)) ||
    referenceDisplay(type, wanted, held, allowReferenceCaption)
  )
    normalized["displayValue"] = wanted["displayValue"];
  return normalized;
}
