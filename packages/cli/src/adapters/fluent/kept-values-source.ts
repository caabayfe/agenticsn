import type { KeptValue } from "@snagentic/core";
import { ts } from "ts-morph";

// Sets the kept values back in the files a conversion changed (ADR-0063 item 2), so the instance's
// value is gone before the draft is read: the files it changed, and why each one it could not
// place is refused.
export function keepValuesInFiles(
  files: ReadonlyMap<string, string>,
  original: ReadonlyMap<string, string>,
  kept: readonly KeptValue[],
): { readonly changed: Map<string, string>; readonly unplaced: string[] } {
  const changed = new Map<string, string>();
  const placed = new Set<string>();
  for (const [path, text] of kept.length === 0 ? [] : files) {
    if (!path.endsWith(".ts") || original.get(path) === text) continue;
    const rewritten = keepValuesIn(path, text, kept, placed);
    if (rewritten !== null) changed.set(path, rewritten);
  }
  const unplaced = kept
    .filter((k) => !placed.has(k.property))
    .map((k) => `${k.updateName}: its value could not be kept as source holds it`);
  return { changed, unplaced };
}

// Sets each kept property's value back in converted Fluent text, as source held it (ADR-0063
// item 2), in the object that names the property. Returns the changed text, or null when the
// text names none of them. `placed` gains each property it set.
export function keepValuesIn(
  path: string,
  text: string,
  kept: readonly KeptValue[],
  placed: Set<string>,
): string | null {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const edits: { start: number; end: number; text: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const name = stringProperty(node, "name");
      const wanted = kept.find((k) => k.property === name?.value);
      const value = member(node, "value");
      if (wanted !== undefined && value !== undefined) {
        const at = value.initializer;
        edits.push({
          start: at.getStart(source),
          end: at.getEnd(),
          text: JSON.stringify(wanted.value),
        });
        placed.add(wanted.property);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  if (edits.length === 0) return null;
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((out, e) => `${out.slice(0, e.start)}${e.text}${out.slice(e.end)}`, text);
}

function member(node: ts.ObjectLiteralExpression, key: string): ts.PropertyAssignment | undefined {
  return node.properties.find(
    (p): p is ts.PropertyAssignment =>
      ts.isPropertyAssignment(p) &&
      (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) &&
      p.name.text === key,
  );
}

function stringProperty(node: ts.ObjectLiteralExpression, key: string) {
  const found = member(node, key);
  return found !== undefined && ts.isStringLiteralLike(found.initializer)
    ? { value: found.initializer.text }
    : undefined;
}
