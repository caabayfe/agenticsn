import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ClientFolders } from "@snagentic/core";
import { replaceFile } from "../fs/replace-file";
import { readStateText } from "../state/state-file";
import { FsWorkspaceStore } from "../workspace/fs-workspace-store";

const answersFile = (pack: string): string => `${pack}-workshop.json`;

// What a folder holds; nothing where there is none, or where a file is.
const namesIn = (folder: string): Promise<string[]> => readdir(folder).catch(() => []);

// The clients' folders on the person's own disk (ADR-0091): <folder>/<client>/<pack>-workshop.json,
// and beside it each folder of files made for an install.
export const clientFolders: ClientFolders = {
  async clients(folder, pack) {
    const names: string[] = [];
    for (const name of await namesIn(folder)) {
      if ((await namesIn(join(folder, name))).includes(answersFile(pack))) {
        names.push(name.normalize("NFC"));
      }
    }
    return names.sort((a, b) => a.localeCompare(b));
  },
  file: (folder, pack, client) => join(folder, client, answersFile(pack)),
  async read(folder, pack, client) {
    const text = await readStateText(join(folder, client, answersFile(pack)));
    if (text === null) return null;
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  },
  write: (folder, pack, client, document) =>
    replaceFile(join(folder, client, answersFile(pack)), `${JSON.stringify(document, null, 2)}\n`),
  async make(folder, client, name, files) {
    const made = join(folder, client, name);
    await mkdir(join(folder, client), { recursive: true });
    // Not recursive: a folder that exists is refused, and never written into.
    await mkdir(made);
    for (const [file, text] of files) await writeFile(join(made, file), text);
    return made;
  },
  async folders(folder, client) {
    const at = join(folder, client);
    const all = await readdir(at, { withFileTypes: true });
    return all
      .filter((entry) => entry.isDirectory())
      .map(({ name }) => ({ name, path: join(at, name) }));
  },
  isInsideGitRepository: (folder) => new FsWorkspaceStore().isInsideGitRepository(folder),
};
