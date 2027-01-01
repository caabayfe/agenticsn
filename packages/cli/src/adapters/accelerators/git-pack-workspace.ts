import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  differsOnlyInSdk,
  type InstalledModule,
  InstallStopError,
  InstanceName,
  instancePaths,
  type MaterializedFile,
  modulesInstalledBy,
  type PackMerge,
  type PackWorkspace,
  type PreviousAdd,
  type RepeatedProperty,
  type SourceCopy,
  type SourceVersion,
} from "@snagentic/core";
import { repeatedProperties } from "../fluent/repeated-properties";
import { GitCommandFailedError, runGit, runGitOrThrow } from "../git/run-git";
import { fromYamlStrings } from "../yaml/own-style";
import { type Plumbing, packTree, plumbing } from "./pack-tree";
import { pendingSource } from "./pending-source";
import { changedSince, copySource } from "./source-copy";

// Pack commits are snagentic's, as mirror commits are (ADR-0007).
const IDENTITY = {
  GIT_AUTHOR_NAME: "snagentic",
  GIT_AUTHOR_EMAIL: "snagentic@localhost",
  GIT_COMMITTER_NAME: "snagentic",
  GIT_COMMITTER_EMAIL: "snagentic@localhost",
};

const WRITTEN = "Pack-Written";
const KEPT = "Pack-Kept";
// The module the paths after it came with, up to the next one (ADR-0095).
const MODULE = "Pack-Module";

// What this add wrote and kept, for the next version's `previous`: the kept paths whose module
// nobody recorded come first, then each module with its own.
function trailersOf(
  files: readonly MaterializedFile[],
  keep: readonly string[],
  owners: ReadonlyMap<string, string>,
): string[] {
  const lines = [
    ...files.map((f) => ({ module: f.capability, line: `${WRITTEN}: ${f.path}` })),
    ...keep.map((k) => ({ module: owners.get(k) ?? "", line: `${KEPT}: ${k}` })),
  ];
  const modules = [...new Set(lines.map((l) => l.module))].sort();
  return modules.flatMap((module) => [
    ...(module === "" ? [] : [`${MODULE}: ${module}`]),
    ...lines
      .filter((l) => l.module === module)
      .map((l) => l.line)
      .sort(),
  ]);
}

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

  branch(pack: string): string {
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
    const written: string[] = [];
    const kept: string[] = [];
    const owners = new Map<string, string>();
    let owner = "";
    for (const line of body.split("\n")) {
      const [, name, value = ""] = /^(Pack-\w+): (.+)$/.exec(line) ?? [];
      if (name === MODULE) owner = value;
      if (name !== WRITTEN && name !== KEPT) continue;
      (name === WRITTEN ? written : kept).push(value);
      if (owner !== "") owners.set(value, owner);
    }
    return { written, kept, ...(owners.size === 0 ? {} : { owners }) };
  }

  // Changed or removed since the pack's last add, in the working tree.
  async edited(pack: string, paths: readonly string[]): Promise<readonly string[]> {
    const head = await this.head(pack);
    if (head === null) return [];
    const changed = new Set(await changedSince(this.root, head));
    return (await this.present(paths)).filter((path) => changed.has(path));
  }

  copyWith(versions: readonly SourceVersion[]): Promise<SourceCopy> {
    return copySource(this.root, versions, (pack) => this.head(pack));
  }

  pendingSource(): Promise<readonly string[]> {
    return pendingSource(this.root, this.instance);
  }

  async commit(
    pack: string,
    mirror: string,
    files: readonly MaterializedFile[],
    message: string,
    keep: readonly string[],
  ) {
    const head = await this.head(pack);
    const kept = head === null ? [] : keep.map((k): [string, string] => [head, k]);
    const tree = await packTree(this.git, this.root, mirror, files, kept);
    if (
      head !== null &&
      (await this.git(this.root, ["rev-parse", `${head}^{tree}`], {})) === tree
    ) {
      return head;
    }
    const trailers = trailersOf(files, keep, (await this.previous(pack)).owners ?? new Map());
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
        const said = merged.stderr.trim() || merged.stdout.trim();
        // git's words are in the user's language: whether files are edited says it in any.
        const edited = await runGitOrThrow(["diff", "--name-only", "HEAD"], this.root);
        if (edited.trim() === "") throw new GitCommandFailedError(["merge", branch], said);
        throw new InstallStopError("local-changes", `git merge ${branch} failed: ${said}`);
      }
      const left = await this.withoutSdkConflicts(conflicts);
      if (left.length > 0) return { branch, conflicts: left, repeated: [] };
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

  // The conflicts a person must resolve. A project snagentic made for a form section before a
  // module shipped it conflicts on the SDK version alone: the pack's copy is taken.
  private async withoutSdkConflicts(conflicts: readonly string[]): Promise<string[]> {
    const left: string[] = [];
    for (const path of conflicts) {
      const [ours, theirs] = await Promise.all(
        [2, 3].map((stage) => runGit(["show", `:${stage}:${path}`], this.root)),
      );
      const settled =
        /^source\/[^/]+\/package\.json$/.test(path) &&
        ours?.exitCode === 0 &&
        theirs?.exitCode === 0 &&
        differsOnlyInSdk(ours.stdout, theirs.stdout);
      if (!settled) {
        left.push(path);
        continue;
      }
      await runGitOrThrow(["checkout", "--quiet", "--theirs", "--", path], this.root);
      await runGitOrThrow(["add", "--", path], this.root);
    }
    return left;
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
