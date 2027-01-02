import { rm } from "node:fs/promises";
import { join } from "node:path";
import { INSTALL_LIMITS, type InstallJournal, type InstallRecord } from "@snagentic/core";
import { z } from "zod";
import { replaceFile } from "../fs/replace-file";
import { parseStateFile, readStateText } from "./state-file";

const Deletion = z.object({ table: z.string(), version: z.string().exactOptional() });
const Removals = z.object({
  deletions: z.array(
    z.union([
      Deletion.extend({ sysId: z.string() }),
      Deletion.extend({ keys: z.record(z.string(), z.string()) }),
    ]),
  ),
  released: z.array(z.string()),
});

// Fields it doesn't know are kept, for a journal a newer version wrote.
const InstallFile: z.ZodType<InstallRecord> = z.looseObject({
  planId: z.string(),
  startedAt: z.string(),
  steps: z.array(
    z.object({
      step: z.string(),
      outcome: z.enum(["done", "skipped", "stopped"]),
      detail: z.string(),
      seconds: z.number(),
      progressId: z.string().exactOptional(),
      code: z.string().exactOptional(),
    }),
  ),
  apps: z.array(z.string()).exactOptional(),
  // Absent from journals written by 2.19 and earlier: the install then refuses to resume them
  // (spec 014, F7).
  approved: z
    .object({
      pack: z.string(),
      version: z.string(),
      modules: z.array(z.string()),
      content: z.string(),
      updates: z.array(z.string()).exactOptional(),
      removals: Removals.exactOptional(),
    })
    .exactOptional(),
  // Absent from journals written by 2.36 and earlier (ADR-0071).
  request: z
    .looseObject({
      processes: z.array(z.string()).exactOptional(),
      modules: z.array(z.string()).exactOptional(),
      source: z.union([
        z.object({ kind: z.enum(["demo", "none"]) }),
        z.object({ kind: z.literal("directory"), directory: z.string() }),
      ]),
      domain: z.string().exactOptional(),
      licences: z.array(z.string()).exactOptional(),
      keepApps: z.boolean().exactOptional(),
    })
    .exactOptional(),
  // Only for a plan its limits approved (ADR-0082).
  limits: z
    .object({ allow: z.array(z.enum(INSTALL_LIMITS)), by: z.string(), at: z.string() })
    .exactOptional(),
});

// A journal written before profiles went (ADR-0084) may hold one. Read without it, the request would
// say "every module", so the whole request is left out: the person asks for the install again.
const askedByProfile = ({ request }: InstallRecord): boolean =>
  request !== undefined && "profile" in request;

function withoutRequest({ request: _, ...record }: InstallRecord): InstallRecord {
  return record;
}

// .snagentic/<name>/install.json, replaced atomically like the push journal (ADR-0038, item
// 2.5). The workspace lock keeps two installs from running on one instance at once.
export class JsonInstallJournal implements InstallJournal {
  private readonly path: string;

  constructor(directory: string) {
    this.path = join(directory, "install.json");
  }

  async read(): Promise<InstallRecord | null> {
    const text = await readStateText(this.path);
    if (text === null) return null;
    const record = parseStateFile(
      this.path,
      text,
      InstallFile,
      `delete ${this.path}, then install again: the install starts over from a new plan`,
    );
    return askedByProfile(record) ? withoutRequest(record) : record;
  }

  async write(record: InstallRecord): Promise<void> {
    await replaceFile(this.path, `${JSON.stringify(record, null, 2)}\n`);
  }

  async clear(): Promise<void> {
    await rm(this.path, { force: true });
  }
}
