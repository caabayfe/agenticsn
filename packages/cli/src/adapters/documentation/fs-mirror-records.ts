import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { MirrorListing, MirrorRecord, MirrorRecords } from "@snagentic/core";
import { scanPosix } from "../fs/posix-paths";
import { fromYamlStrings } from "../yaml/own-style";

const isMap = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// A record's own file, <slug>--<sys_id>.yaml; not a long field's or a children file.
const RECORD_FILE = /--([A-Za-z0-9_]{1,64})\.yaml$/;

function textFields(record: Record<string, unknown>): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const [name, value] of Object.entries(record)) {
    if (name !== "_meta" && typeof value === "string") {
      fields[name] = value;
    }
  }
  return fields;
}

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

// A long field's file: <base>.<field>.<ext>; a children file: <base>.children.<table>.yaml
// (ADR-0017).
function partOfFile(
  base: string,
  file: string,
): { readonly field: string } | { readonly children: string } | null {
  const parts = file.slice(base.length + 1).split(".");
  if (parts.length === 3 && parts[0] === "children" && parts[1] !== undefined) {
    return { children: parts[1] };
  }
  return parts.length === 2 && parts[0] !== undefined && parts[0] !== "children"
    ? { field: parts[0] }
    : null;
}

// A table's files across the mirror's scopes: each record's base (<scope>/<table>/<leaf>) by
// sys_id, the first found as a search for that one record would find it, and each folder's files.
interface TableIndex {
  readonly bases: ReadonlyMap<string, string>;
  readonly folders: ReadonlyMap<string, readonly string[]>;
}

export type ScanFiles = (pattern: string, cwd: string) => AsyncIterable<string>;

// Records of one instance's mirror, found by table and sys_id (instances/<name>/metadata/
// <scope>/<table>/<slug>--<sys_id>.yaml). A PDI's mirror holds about a million files, so each
// table is searched once, on its first read, for all its records: one search per record made a
// documentation check take minutes (pdi15, 2026-12-08). Built per check, it never outlives a pull.
export class FsMirrorRecords implements MirrorRecords {
  private readonly tables = new Map<string, Promise<TableIndex>>();

  constructor(
    private readonly metadata: string,
    private readonly mirrorHead: () => Promise<string | null>,
    private readonly scanFiles: ScanFiles = scanPosix,
  ) {}

  head(): Promise<string | null> {
    return this.mirrorHead();
  }

  private index(table: string): Promise<TableIndex> {
    let found = this.tables.get(table);
    if (found === undefined) {
      found = this.indexOf(table);
      this.tables.set(table, found);
    }
    return found;
  }

  private async indexOf(table: string): Promise<TableIndex> {
    const bases = new Map<string, string>();
    const folders = new Map<string, string[]>();
    if (!existsSync(this.metadata)) return { bases, folders };
    for await (const path of this.scanFiles(`*/${table}/*`, this.metadata)) {
      const cut = path.lastIndexOf("/");
      const folder = path.slice(0, cut);
      const leaf = path.slice(cut + 1);
      const files = folders.get(folder) ?? [];
      if (files.length === 0) folders.set(folder, files);
      files.push(leaf);
      const sysId = RECORD_FILE.exec(leaf)?.[1];
      if (sysId !== undefined && !bases.has(sysId))
        bases.set(sysId, path.slice(0, -".yaml".length));
    }
    return { bases, folders };
  }

  async read(table: string, sysId: string): Promise<MirrorRecord | null> {
    const index = await this.index(table);
    const base = index.bases.get(sysId);
    if (base === undefined) {
      return null;
    }
    const parsed = fromYamlStrings(await readFile(join(this.metadata, `${base}.yaml`), "utf8"));
    const record = isMap(parsed) ? parsed : {};
    const meta = isMap(record["_meta"]) ? record["_meta"] : {};
    const fields = textFields(record);
    const folder = base.slice(0, base.lastIndexOf("/"));
    const leaf = base.slice(base.lastIndexOf("/") + 1);
    const children: Record<string, string> = {};
    const parts = (index.folders.get(folder) ?? []).filter((file) => file.startsWith(`${leaf}.`));
    for (const file of parts.sort()) {
      const part = partOfFile(leaf, file);
      if (part === null) {
        continue;
      }
      const text = await readFile(join(this.metadata, folder, file), "utf8");
      if ("field" in part) {
        fields[part.field] = text;
      } else {
        children[part.children] = text;
      }
    }
    const hash = meta["hash"];
    return { hash: typeof hash === "string" ? hash : "", fields, children };
  }

  list(table: string, signal: AbortSignal): Promise<readonly MirrorListing[]> {
    return this.scan(table, signal, () => true);
  }

  // Reads each file's text first and parses only those with a line `<field>: <value>`, so a
  // search of the dictionary (143,000 records on a PDI) stays fast.
  find(
    table: string,
    field: string,
    values: readonly string[],
    signal: AbortSignal,
  ): Promise<readonly MirrorListing[]> {
    const wanted = new Set(values);
    const line = new RegExp(`^${field}: ['"]?([^'"\n]*)['"]?$`, "m");
    return this.scan(table, signal, (text) => wanted.has(line.exec(text)?.[1] ?? "\u0000"));
  }

  private async scan(
    table: string,
    signal: AbortSignal,
    keep: (text: string) => boolean,
  ): Promise<readonly MirrorListing[]> {
    if (!existsSync(this.metadata)) {
      return [];
    }
    const listings: MirrorListing[] = [];
    // Glob order follows the file system (sorted on macOS, not on Linux); sort for a stable result.
    const paths = await Array.fromAsync(this.scanFiles(`*/${table}/*.yaml`, this.metadata));
    for (const path of paths.sort()) {
      signal.throwIfAborted();
      const leaf = path.slice(path.lastIndexOf("/") + 1);
      const sysId = RECORD_FILE.exec(leaf)?.[1];
      if (sysId === undefined || leaf.slice(0, -`--${sysId}.yaml`.length).includes(".")) {
        continue;
      }
      const source = await readFile(join(this.metadata, path), "utf8");
      if (!keep(source)) {
        continue;
      }
      const parsed = fromYamlStrings(source);
      const record = isMap(parsed) ? parsed : {};
      const meta = isMap(record["_meta"]) ? record["_meta"] : {};
      const updatedBy = text(meta["sys_updated_by"]);
      const updatedOn = text(meta["sys_updated_on"]);
      listings.push({
        sysId,
        scope: path.slice(0, path.indexOf("/")),
        fields: textFields(record),
        ...(updatedBy === undefined ? {} : { updatedBy }),
        ...(updatedOn === undefined ? {} : { updatedOn }),
      });
    }
    return listings;
  }
}
