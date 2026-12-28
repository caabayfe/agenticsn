// A field of a value whose shape is not known: what the page was sent, or keeps in a button.
export const read = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
