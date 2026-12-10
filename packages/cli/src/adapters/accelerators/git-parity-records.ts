import {
  PARITY_FILE,
  type ParityRecord,
  type ParityRecords,
  SnagenticError,
} from "@snagentic/core";
import { z } from "zod";
import { runGitOrThrow } from "../git/run-git";

class ParityRecordInvalidError extends SnagenticError {
  constructor(path: string) {
    super(
      "parity-record-invalid",
      "precondition",
      `${path} is not a record snagentic wrote`,
      `restore it from git history (git log -- ${path}), or install on the development instance again`,
    );
  }
}

const Component = z.object({
  kind: z.enum(["plugin", "app"]),
  id: z.string(),
  version: z.string().nullable(),
});
const Action = z.object({
  module: z.string(),
  key: z.string(),
  done: z.boolean(),
  script: z.string().nullable(),
});
const Record = z.object({
  pack: z.string(),
  version: z.string(),
  instance: z.string(),
  planId: z.string(),
  completedAt: z.string(),
  selection: z.object({ profile: z.string().nullable(), modules: z.array(z.string()) }),
  modules: z.array(z.string()),
  components: z.array(Component),
  actions: z.array(Action),
});

// The completed development installs a workspace committed (ADR-0038 section 5): each
// accelerators/installs/<instance>/<pack>-<plan id>/parity.json on the working branch, read from
// HEAD, so a file edited and not committed never counts.
export class GitParityRecords implements ParityRecords {
  constructor(private readonly root: string) {}

  async read(pack: string, instance: string): Promise<readonly ParityRecord[]> {
    const installs = `accelerators/installs/${instance}/`;
    const listed = await runGitOrThrow(
      ["ls-tree", "-r", "--name-only", "HEAD", "--", installs],
      this.root,
    );
    const paths = listed.split("\n").filter((path) => {
      const [planId, file, ...rest] = path.startsWith(`${installs}${pack}-`)
        ? path.slice(`${installs}${pack}-`.length).split("/")
        : [];
      return /^[0-9a-f]+$/.test(planId ?? "") && file === PARITY_FILE && rest.length === 0;
    });
    const records: ParityRecord[] = [];
    for (const path of paths) {
      const text = await runGitOrThrow(["show", `HEAD:${path}`], this.root);
      const parsed = Record.safeParse(parseJson(text));
      if (!parsed.success || parsed.data.instance !== instance || parsed.data.pack !== pack) {
        throw new ParityRecordInvalidError(path);
      }
      records.push(parsed.data);
    }
    return records;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
