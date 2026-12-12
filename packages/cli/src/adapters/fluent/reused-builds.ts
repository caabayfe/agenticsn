import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import type { FluentBuildOutcome, FluentRuntime } from "./sdk-runtime";

// Builds reused by content within one run (ADR-0069). One install step built the same projects
// about ten times: its plan, its gate (each project now and at its ledger commit), the plan again,
// and the push's own plan, each SDK build taking 5 to 30 s (pdi15, 2026-12-08). A build is a
// function of the project's files, so a second build of identical files is answered with the
// first's output, written into the new copy. Only a successful build that wrote nothing but
// dist/ is reused: one that generated keys or failed runs again, as before.

// What one build wrote, and what it answered.
interface Kept {
  readonly records: readonly string[];
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly bytes: number;
}

// Enough for the largest workspace's projects several times over (pdi15's global project builds
// 6 MB of XML).
const DEFAULT_LIMIT = 256 * 1024 * 1024;
const OUTPUT = "dist/";

const posix = (path: string) => (sep === "/" ? path : path.split(sep).join("/"));

// Every file of the copy by project-relative path, or null when it holds anything but folders and
// files (a link): its content would not show in the key. Walked a folder at a time, so a link is
// never followed (a link to the temporary folder would walk all of it).
async function filesOf(dir: string): Promise<Map<string, Uint8Array> | null> {
  const files = new Map<string, Uint8Array>();
  const folders = [dir];
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) folders.push(path);
      else if (!entry.isFile()) return null;
      else files.set(posix(path.slice(dir.length + 1)), await readFile(path));
    }
  }
  return files;
}

function keyOf(sdkVersion: string, files: ReadonlyMap<string, Uint8Array>): string {
  const hash = createHash("sha256").update(`${sdkVersion}\0`);
  for (const path of [...files.keys()].sort()) {
    const content = files.get(path) ?? new Uint8Array();
    hash.update(`${path}\0${content.length}\0`).update(content);
  }
  return hash.digest("hex");
}

const same = (a: Uint8Array | undefined, b: Uint8Array) =>
  a !== undefined && a.length === b.length && Buffer.compare(a, b) === 0;

// What the build wrote, or null when it changed or removed anything outside dist/.
function written(
  before: ReadonlyMap<string, Uint8Array>,
  after: ReadonlyMap<string, Uint8Array>,
): Map<string, Uint8Array> | null {
  if ([...before.keys()].some((path) => !after.has(path))) return null;
  const output = new Map<string, Uint8Array>();
  for (const [path, content] of after) {
    if (same(before.get(path), content)) continue;
    if (!path.startsWith(OUTPUT)) return null;
    output.set(path, content);
  }
  return output;
}

async function restore(dir: string, kept: Kept): Promise<FluentBuildOutcome> {
  for (const [path, content] of kept.files) {
    const file = join(dir, ...path.split("/"));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return { success: true, records: [...kept.records] };
}

export function reusedBuilds(runtime: FluentRuntime, limit = DEFAULT_LIMIT): FluentRuntime {
  // Insertion order is recency: a reused build is moved to the end, the oldest evicted first.
  const kept = new Map<string, Kept>();
  let bytes = 0;
  const keep = (key: string, entry: Kept) => {
    kept.set(key, entry);
    bytes += entry.bytes;
    for (const [oldest, old] of kept) {
      if (bytes <= limit) break;
      kept.delete(oldest);
      bytes -= old.bytes;
    }
  };
  return {
    sdkVersion: runtime.sdkVersion,
    ...(runtime.isolation === undefined ? {} : { isolation: runtime.isolation }),
    async build(dir) {
      const before = await filesOf(dir);
      if (before === null) return runtime.build(dir);
      const key = keyOf(runtime.sdkVersion, before);
      const reused = kept.get(key);
      if (reused !== undefined) {
        kept.delete(key);
        kept.set(key, reused);
        return restore(dir, reused);
      }
      const outcome = await runtime.build(dir);
      if (!outcome.success) return outcome;
      const after = await filesOf(dir);
      const files = after === null ? null : written(before, after);
      if (files === null) return outcome;
      const size = [...files.values()].reduce((n, content) => n + content.length, 0);
      keep(key, { records: [...outcome.records], files, bytes: size });
      return outcome;
    },
    transform: (dir, records, host, exchange) => runtime.transform(dir, records, host, exchange),
  };
}
