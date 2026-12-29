// Untyped XML as the parser gives it, read without trusting its shape.

export type Node = Readonly<Record<string, unknown>>;

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const child = (value: unknown, name?: string): Node => {
  const found = name === undefined ? value : isNode(value) ? value[name] : undefined;
  return isNode(found) ? found : {};
};

// An element that may repeat: the parser gives one of them as itself, and an empty one as "".
export const asList = (value: unknown): readonly Node[] =>
  value === undefined
    ? []
    : (Array.isArray(value) ? value : [value]).map((v) => {
        return isNode(v) ? v : { "#text": v };
      });

export function attribute(node: Node, name: string): string {
  const value = node[`@${name}`];
  return typeof value === "string" ? value : "";
}

// The text of an element: its own, or that of its runs, each with a format of its own. Phonetic
// hints (rPh) are not part of it.
export function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (!isNode(value)) return "";
  const own = value["#text"];
  if (typeof own === "string") return own;
  const runs = asList(value["r"]).map((run) => textOf(run["t"]));
  return textOf(value["t"]) + runs.join("");
}
