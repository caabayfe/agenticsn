// The pieces every part of a workshop.yaml is read with.
import { type Fields, fieldsOf, trimmedText } from "../../../kernel/untyped";
import type { Choices } from "./workshop";

export type Say = (problem: string) => void;

// A key nobody reads is a misspelt one.
export function known(fields: Fields, keys: readonly string[], say: Say): void {
  for (const key of Object.keys(fields)) if (!keys.includes(key)) say(`has no key ${key}`);
}

export function needed(fields: Fields, key: string, say: Say): string {
  const text = trimmedText(fields[key]);
  if (text === "") say(`needs ${key}`);
  return text;
}

export const optional = (fields: Fields, key: string): string | null =>
  trimmedText(fields[key]) || null;

// One text, or a list of them.
export const texts = (value: unknown): readonly string[] =>
  (Array.isArray(value) ? value : [value]).map(trimmedText).filter((text) => text !== "");

export const entries = (value: unknown): readonly Fields[] =>
  Array.isArray(value) ? value.map((entry) => fieldsOf(entry) ?? {}) : [];

// Names with a number each.
export function numbers(fields: Fields, key: string, say: Say): Record<string, number> | null {
  if (fields[key] === undefined) return null;
  const said = Object.entries(fieldsOf(fields[key]) ?? {});
  const read = said.flatMap(([name, n]) => (typeof n === "number" && n > 0 ? [[name, n]] : []));
  if (read.length === 0 || read.length < said.length) {
    say(`${key} names each target and its number of working days`);
    return null;
  }
  return Object.fromEntries(read);
}

export function choices(fields: Fields, key: string, say: Say): Choices | null {
  if (fields[key] === undefined) return null;
  const said = Object.entries(fieldsOf(fields[key]) ?? {});
  if (said.length === 0 || said.some(([, value]) => typeof value !== "string")) {
    say(`${key} names each choice and the text it stands for`);
    return null;
  }
  return Object.fromEntries(said.map(([label, value]) => [label, trimmedText(value)]));
}
