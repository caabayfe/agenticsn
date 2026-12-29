import { randomUUID } from "node:crypto";
import { link, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { ConsoleRecord } from "../../console/control";
import type { ConsoleRecords } from "../../console/open-console";
import { readStateText } from "../state/state-file";

const RecordFile = z.object({
  host: z.string().regex(/^127\.0\.0\.1:\d+$/),
  key: z.string().min(1),
});

function parse(text: string | null): ConsoleRecord | null {
  if (text === null) return null;
  try {
    const parsed = RecordFile.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// console.json, beside the person's settings (ADR-0090). Written whole and then linked into
// place, which fails when there is one: a claim is atomic and nobody reads half a file. Only the
// person can read it: it holds the key that opens and stops their console.
export function consoleRecords(settingsFile: string): ConsoleRecords {
  const file = join(dirname(settingsFile), "console.json");
  const read = async () => parse(await readStateText(file));
  return {
    read,
    async claim(record) {
      await mkdir(dirname(file), { recursive: true });
      // One nobody can read as a record says nothing of a console.
      if ((await read()) === null) await rm(file, { force: true });
      const temporary = `${file}.${randomUUID()}.tmp`;
      await writeFile(temporary, `${JSON.stringify(record)}\n`, { mode: 0o600 });
      try {
        await link(temporary, file);
        return true;
      } catch {
        return false;
      } finally {
        await rm(temporary, { force: true });
      }
    },
    async drop(record) {
      if ((await read())?.key === record.key) await rm(file, { force: true });
    },
  };
}
