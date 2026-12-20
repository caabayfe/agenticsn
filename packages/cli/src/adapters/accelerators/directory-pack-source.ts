import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import type { PackSource } from "@snagentic/core";
import { parse } from "yaml";
import { isFileBrowserFile } from "../fs/file-browser-files";

const MANIFEST = "accelerator.yaml";

// Packs as directories holding an accelerator.yaml, under each root (ADR-0026, ADR-0038). A root
// that does not exist holds no packs. A pack found under an earlier root hides one under a later.
export class DirectoryPackSource implements PackSource {
  constructor(private readonly roots: readonly string[]) {}

  private async where(id: string): Promise<string | null> {
    for (const root of this.roots) {
      const path = join(root, id, MANIFEST);
      if ((await readFile(path, "utf8").catch(() => null)) !== null) return path;
    }
    return null;
  }

  async ids(): Promise<readonly string[]> {
    const ids = new Set<string>();
    for (const root of this.roots) {
      for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
        if (entry.isDirectory() && (await this.where(entry.name)) !== null) ids.add(entry.name);
      }
    }
    return [...ids].sort();
  }

  async files(id: string): Promise<ReadonlyMap<string, string>> {
    const manifest = await this.where(id);
    if (manifest === null) return new Map();
    const root = dirname(manifest);
    const names = await readdir(root, { recursive: true, withFileTypes: true });
    const files = new Map<string, string>();
    // A file browser's own files are the disk's, not the pack's.
    const own = names.filter((e) => e.isFile() && !isFileBrowserFile(e.name));
    for (const entry of own) {
      const full = join(entry.parentPath, entry.name);
      files.set(relative(root, full).split(sep).join("/"), await readFile(full, "utf8"));
    }
    return new Map([...files].sort(([a], [b]) => a.localeCompare(b)));
  }

  parse(text: string): unknown {
    return parse(text);
  }
}
