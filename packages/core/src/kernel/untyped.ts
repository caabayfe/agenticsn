// Reading a value whose shape is not known: a parsed file, an answer of the instance.

export type Fields = Readonly<Record<string, unknown>>;

// The value's own fields, or null when it is not an object (a list is not one).
export const fieldsOf = (value: unknown): Fields | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;

// One own field of a value; undefined when the value is not an object, or lacks it.
export const fieldOf = (value: unknown, name: string): unknown =>
  value !== null && typeof value === "object" && Object.hasOwn(value, name)
    ? Reflect.get(value, name)
    : undefined;

// A text without the space around it; empty for anything else.
export const trimmedText = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";
