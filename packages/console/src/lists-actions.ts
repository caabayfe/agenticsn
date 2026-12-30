// What the controls of the client's lists mean, by the name and the value the page wrote in them.
import type { ListsAction } from "./client-data";
import { read } from "./read";

function parsed(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

const texts = (value: string, ...names: readonly string[]): readonly string[] | null => {
  const at = parsed(value);
  const found = names.map((name) => read(at, name));
  return found.every((text) => typeof text === "string") ? found : null;
};

// A field or a drop-down of the lists: the match of a sheet carries which one in its name.
export function listsChanged(name: string, value: string): ListsAction | null {
  if (name === "lists-pick") return { type: name, file: value };
  if (name === "lists-domain") return { type: name, domain: value };
  const at = name.indexOf(":");
  const [kind, which] = [name.slice(0, at), name.slice(at + 1)];
  if (kind === "lists-sheet") {
    return { type: kind, sheet: which, list: value === "" ? null : value };
  }
  if (kind !== "lists-column") return null;
  const [sheet, heading] = texts(which, "sheet", "heading") ?? [];
  return sheet === undefined || heading === undefined
    ? null
    : { type: kind, sheet, heading, label: value };
}

const PLAIN = [
  "lists",
  "lists-take",
  "lists-drop",
  "lists-compare",
  "lists-join",
  "lists-load",
] as const;

export function listsPressed(name: string, value: string): ListsAction | null {
  const plain = PLAIN.find((known) => known === name);
  if (plain !== undefined) return { type: plain };
  const list = value === "" ? null : value;
  switch (name) {
    case "lists-open":
      return { type: name, list };
    case "lists-download":
      return { type: name, empty: false, list };
    case "lists-download-empty":
      return { type: "lists-download", empty: true, list };
    case "lists-other":
      return { type: name, name: value };
    case "lists-same": {
      const [person, other] = texts(value, "name", "other") ?? [];
      return person === undefined || other === undefined
        ? null
        : { type: name, name: person, other };
    }
    default:
      return null;
  }
}
