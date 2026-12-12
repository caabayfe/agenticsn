// The records a module's source deletes (ADR-0031 item 7): each `Now.del` in its Fluent files.
// A push deletes the record where the instance still holds it, so the install plan names them
// for the admin before the run, and each step's push deletes no other (pdi15, 2026-12-08). Pure:
// read from the files' text.

// By sys_id, or, for a record the platform names by its keys (a related list's layout), by the
// plain string values of those keys; a key given by a reference (Now.ref) is left out.
export type PlannedDeletion =
  | { readonly table: string; readonly sysId: string }
  | { readonly table: string; readonly keys: Readonly<Record<string, string>> };

const BY_ID = /^Now\.del\(\s*['"]([a-z0-9_]+)['"]\s*,\s*['"]([0-9a-f]{32})['"]\s*\)/;
const BY_KEYS = /^Now\.del\(\s*['"]([a-z0-9_]+)['"]\s*,\s*\{/;
const STRING_KEY = /([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(?:'([^'\\]*)'|"([^"\\]*)")/g;

// The object literal opened just before `start`, with the text of nested calls and objects (a
// Now.ref's own keys) blanked: only its own top-level keys remain.
function topLevel(text: string, start: number): string {
  let depth = 0;
  let own = "";
  for (const c of text.slice(start)) {
    if (c === "(" || c === "{") depth++;
    else if (c === ")" || c === "}") {
      if (depth === 0) return own;
      depth--;
    } else if (depth === 0) own += c;
    if (depth > 0) own += " ";
  }
  return own;
}

function keysOf(literal: string): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const [, key, single, double] of literal.matchAll(STRING_KEY)) {
    const value = single ?? double;
    if (key !== undefined && value !== undefined) keys[key] = value;
  }
  return keys;
}

// The Now.del starting the text, when the plan can name its record.
function deletionAt(text: string): PlannedDeletion | null {
  const byId = BY_ID.exec(text);
  if (byId?.[1] !== undefined && byId[2] !== undefined) return { table: byId[1], sysId: byId[2] };
  const byKeys = BY_KEYS.exec(text);
  if (byKeys?.[1] === undefined) return null;
  const keys = keysOf(topLevel(text, byKeys[0].length));
  return Object.keys(keys).length === 0 ? null : { table: byKeys[1], keys };
}

export function deletionsOf(text: string): PlannedDeletion[] {
  return [...text.matchAll(/Now\.del\(/g)].flatMap((m) => deletionAt(text.slice(m.index)) ?? []);
}
