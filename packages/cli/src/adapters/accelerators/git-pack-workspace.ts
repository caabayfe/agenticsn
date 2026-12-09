import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type InstalledModule,
  InstanceName,
  instancePaths,
  type MaterializedFile,
  modulesInstalledBy,
  type PackMerge,
  type PackWorkspace,
  type PreviousAdd,
  pushLedgerSubject,
  type RepeatedProperty,
} from "@snagentic/core";
import { childEnvironment } from "../child-environment";
import { repeatedProperties } from "../fluent/repeated-properties";
import { runGit, runGitOrThrow } from "../git/run-git";
import { fromYamlStrings } from "../yaml/own-style";

// Pack commits are snagentic's, as mirror commits are (ADR-0007).
const IDENTITY = {
  GIT_AUTHOR_NAME: "snagentic",
  GIT_AUTHOR_EMAIL: "snagentic@localhost",
  GIT_COMMITTER_NAME: "snagentic",
  GIT_COMMITTER_EMAIL: "snagentic@localhost",
};

const WRITTEN = "Pack-Written";
const KEPT = "Pack-Kept";

// git with extra environment and an optional stdin, for plumbing on a private index.
export type Plumbing = (
  cwd: string,
  args: string[],
  env: Record<string, string>,
  input?: string,
) => Promise<string>;

export const plumbing: Plumbing = async (cwd, args, env, input) => {
  const child = Bun.spawn(["git", ...args], {
    cwd,
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(input),
    stdout: "pipe",
    stderr: "pipe",
    env: childEnvironment({ GIT_TERMINAL_PROMPT: "0", ...env }),
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args[0]} failed: ${err.trim()}`);
  return out.trim();
};

const lines = (text: string) => text.split("\n").filter(Boolean);

// One instance's pack branches in a workspace (ADR-0026, item 2): accelerator/<pack>/<instance>,
// built with plumbing on the instance's mirror, merged into the working branch. File paths are
// workspace-relative (source/<scope>/..., ADR-0031).
export class GitPackWorkspace implements PackWorkspace {
  private readonly remote: string;

  constructor(
    private readonly root: string,
    private readonly instance: string,
    private readonly git: Plumbing = plumbing,
  ) {
    this.remote = instancePaths(InstanceName.parse(instance)).remoteBranch;
  }

  private branch(pack: string): string {
    return `accelerator/${pack}/${this.instance}`;
  }

  async mirrorCommit(): Promise<string | null> {
    const found = await runGit(
      ["rev-parse", "--verify", "--quiet", `${this.remote}^{commit}`],
      this.root,
    );
    return found.exitCode === 0 ? found.stdout.trim() : null;
  }

  async includes(commit: string): Promise<boolean> {
    return (
      (await runGit(["merge-base", "--is-ancestor", commit, "HEAD"], this.root)).exitCode === 0
    );
  }

  async present(paths: readonly string[]): Promise<readonly string[]> {
    if (paths.length === 0) return [];
    const listed = await runGitOrThrow(["ls-files", "--", ...paths], this.root);
    return listed.split("\n").filter(Boolean);
  }

  // The install reports committed on the working branch (accelerators/installs/<instance>/
  // <pack>-<plan id>/report.md), read from HEAD.
  async installReports(pack: string): Promise<readonly string[]> {
    const paths = await this.reportPaths(pack, this.instance);
    return Promise.all(paths.map((path) => this.show(path)));
  }

  // Every module those reports show installed on the instance, with the first report showing it
  // (ADR-0068, decision 4).
  async installedModules(pack: string, instance: string): Promise<readonly InstalledModule[]> {
    const found = new Map<string, string>();
    for (const report of await this.reportPaths(pack, instance)) {
      for (const module of modulesInstalledBy(await this.show(report))) {
        if (!found.has(module)) found.set(module, report);
      }
    }
    return [...found].map(([module, report]) => ({ module, report }));
  }

  private async reportPaths(pack: string, instance: string): Promise<string[]> {
    const installs = `accelerators/installs/${instance}/`;
    const folder = `${installs}${pack}-`;
    const listed = await runGitOrThrow(
      ["ls-tree", "-r", "--name-only", "HEAD", "--", installs],
      this.root,
    );
    return listed.split("\n").filter((path) => {
      const [planId, file, ...rest] = path.startsWith(folder)
        ? path.slice(folder.length).split("/")
        : [];
      return /^[0-9a-f]+$/.test(planId ?? "") && file === "report.md" && rest.length === 0;
    });
  }

  private show(path: string): Promise<string> {
    return runGitOrThrow(["show", `HEAD:${path}`], this.root);
  }

  parse(text: string): unknown {
    return fromYamlStrings(text);
  }

  async previous(pack: string): Promise<PreviousAdd> {
    const head = await this.head(pack);
    const body =
      head === null ? "" : await this.git(this.root, ["log", "-1", "--format=%B", head], {});
    const trailer = (name: string) =>
      body
        .split("\n")
        .filter((line) => line.startsWith(`${name}: `))
        .map((line) => line.slice(name.length + 2));
    return { written: trailer(WRITTEN), kept: trailer(KEPT) };
  }

  // Fluent source changed since the last push to this instance committed its ledgers; all of it
  // before the first. Generated keys build no record of their own.
  async pendingSource(): Promise<readonly string[]> {
    const subject = `^${pushLedgerSubject("[0-9a-f]*", this.instance)}$`;
    const pushed = await runGitOrThrow(
      ["log", "-1", "--format=%H", `--grep=${subject}`, "--", "source/*/snagentic.ledger.yaml"],
      this.root,
    );
    const since = pushed.trim();
    const listed =
      since === ""
        ? await runGitOrThrow(["ls-files", "--", "source"], this.root)
        : await runGitOrThrow(
            ["diff", "--name-only", "--no-renames", since, "HEAD", "--", "source"],
            this.root,
          );
    return listed
      .split("\n")
      .filter((path) => /^source\/[^/]+\/src\//.test(path) && !path.includes("/generated/"))
      .sort();
  }

  async commit(
    pack: string,
    mirror: string,
    files: readonly MaterializedFile[],
    message: string,
    keep: readonly string[],
  ) {
    const head = await this.head(pack);
    const tree = await this.tree(mirror, files, head === null ? [] : keep.map((k) => [head, k]));
    if (
      head !== null &&
      (await this.git(this.root, ["rev-parse", `${head}^{tree}`], {})) === tree
    ) {
      return head;
    }
    // Trailers record what this add wrote and kept, for the next version's `previous`.
    const trailers = [
      ...files.map((f) => `${WRITTEN}: ${f.path}`).sort(),
      ...keep.map((k) => `${KEPT}: ${k}`),
    ];
    const parents = [...(head === null ? [] : ["-p", head]), "-p", mirror];
    const commit = await this.git(
      this.root,
      [
        "commit-tree",
        tree,
        ...parents,
        "-m",
        message,
        ...(trailers.length > 0 ? ["-m", trailers.join("\n")] : []),
      ],
      IDENTITY,
    );
    await this.git(this.root, ["update-ref", `refs/heads/${this.branch(pack)}`, commit], {});
    return commit;
  }

  private async head(pack: string): Promise<string | null> {
    const found = await runGit(
      ["rev-parse", "--verify", "--quiet", `refs/heads/${this.branch(pack)}`],
      this.root,
    );
    return found.exitCode === 0 ? found.stdout.trim() : null;
  }

  // The mirror's tree with the files written and the kept paths as `[commit, path]` has them,
  // built on a private index so the user's index is never touched. The mirror's tree holds about
  // a million files on a PDI, so the files are hashed and staged in one call each: a call per
  // file rewrote that index each time (pdi15, 2026-12-08).
  private async tree(
    mirror: string,
    files: readonly MaterializedFile[],
    kept: readonly (readonly [string, string])[],
  ): Promise<string> {
    const scratch = await mkdtemp(join(tmpdir(), "snagentic-pack-"));
    const env = { GIT_INDEX_FILE: join(scratch, "index") };
    try {
      await this.git(this.root, ["read-tree", mirror], env);
      const written = await this.blobs(scratch, files);
      const entries = [...written, ...(await this.keptBlobs(kept))];
      if (entries.length > 0) {
        const info = entries.map(([blob, path]) => `100644 ${blob}\t${path}\n`).join("");
        await this.git(this.root, ["update-index", "--index-info"], env, info);
      }
      return await this.git(this.root, ["write-tree"], env);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  // Each file's text stored as a blob, as `hash-object --stdin` stores it: no filter applied.
  private async blobs(scratch: string, files: readonly MaterializedFile[]) {
    if (files.length === 0) return [];
    const paths = files.map((_, i) => join(scratch, `blob-${i}`));
    await Promise.all(files.map((f, i) => writeFile(paths[i] ?? "", f.text)));
    const args = ["hash-object", "-w", "--no-filters", "--stdin-paths"];
    const blobs = lines(await this.git(this.root, args, {}, `${paths.join("\n")}\n`));
    return files.map((f, i): [string, string] => [blobs[i] ?? "", f.path]);
  }

  // The kept paths' blobs where their commit has them; a path it lacks is left out.
  private async keptBlobs(kept: readonly (readonly [string, string])[]) {
    if (kept.length === 0) return [];
    const names = kept.map(([commit, path]) => `${commit}:${path}`).join("\n");
    const found = lines(await this.git(this.root, ["cat-file", "--batch-check"], {}, `${names}\n`));
    return kept.flatMap(([, path], i): [string, string][] => {
      const [blob, type] = (found[i] ?? "").split(" ");
      return type === "blob" && blob !== undefined ? [[blob, path]] : [];
    });
  }

  async merge(pack: string): Promise<PackMerge> {
    const branch = this.branch(pack);
    const merged = await runGit(
      ["merge", "--no-edit", "--no-ff", "--no-commit", branch],
      this.root,
    );
    if (merged.exitCode !== 0) {
      const unmerged = await runGitOrThrow(["diff", "--name-only", "--diff-filter=U"], this.root);
      const conflicts = unmerged.split("\n").filter(Boolean);
      if (conflicts.length === 0) {
        throw new Error(
          `git merge ${branch} failed: ${merged.stderr.trim() || merged.stdout.trim()}`,
        );
      }
      return { branch, conflicts, repeated: [] };
    }
    // Nothing to merge: the same version again.
    const open = await runGit(["rev-parse", "-q", "--verify", "MERGE_HEAD"], this.root);
    if (open.exitCode !== 0) return { branch, conflicts: [], repeated: [] };
    const repeated = await this.repeated();
    // As git merge commits: the workspace's pre-commit hook (fluent-keys, validate) never ran on
    // a pack merge; the install runs both itself, later.
    if (repeated.length === 0) {
      await runGitOrThrow(["commit", "--no-edit", "--no-verify", "-q"], this.root);
    }
    return { branch, conflicts: [], repeated };
  }

  // The properties the merge being made set twice, in the TypeScript files it changes.
  private async repeated(): Promise<RepeatedProperty[]> {
    const changed = await runGitOrThrow(["diff", "--cached", "--name-only", "HEAD"], this.root);
    const found: RepeatedProperty[] = [];
    for (const path of changed.split("\n").filter((p) => p.endsWith(".ts"))) {
      const text = await readFile(join(this.root, path), "utf8").catch(() => null);
      if (text === null) continue;
      for (const r of repeatedProperties(path, text)) found.push({ path, ...r });
    }
    return found;
  }
}
