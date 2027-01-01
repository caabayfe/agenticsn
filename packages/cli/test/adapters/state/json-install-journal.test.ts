import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InstallRecord } from "@snagentic/core";
import { JsonInstallJournal } from "../../../src/adapters/state/json-install-journal";

const fresh = () => new JsonInstallJournal(join(mkdtempSync(join(tmpdir(), "install-")), "pdi"));

describe("the install journal (ADR-0038, item 2.5)", () => {
  it("keeps an install's record until it is cleared", async () => {
    const journal = fresh();
    expect(await journal.read()).toBeNull();
    const record = {
      planId: "6c3f87f40b359577",
      startedAt: "2026-10-18T12:00:00.000Z",
      steps: [
        { step: "module foundation", outcome: "done" as const, detail: "5 units", seconds: 2 },
      ],
    };
    await journal.write(record);
    expect(await journal.read()).toEqual(record);
    await journal.clear();
    expect(await journal.read()).toBeNull();
  });

  it("keeps the progress of a component change whose outcome was lost (spec 011, I3 c)", async () => {
    const journal = fresh();
    const lost = {
      step: "install sn_dex 5.3.2",
      outcome: "stopped" as const,
      detail: "the state of sn_dex's install is unknown: socket hang up",
      seconds: 60,
      progressId: "prog9",
    };
    await journal.write({ planId: "p", startedAt: "s", steps: [lost] });
    expect((await journal.read())?.steps[0]).toEqual(lost);
  });

  it("keeps the approved pack, version, modules and content hash a resume checks (spec 014, F7)", async () => {
    const journal = fresh();
    const approved = {
      pack: "itsm",
      version: "0.17.2",
      modules: ["foundation", "incident"],
      content: "a".repeat(64),
    };
    await journal.write({ planId: "p", startedAt: "s", steps: [], approved });
    expect((await journal.read())?.approved).toEqual(approved);
  });

  it("keeps the updates and the deletions that were approved, so a stopped install resumes", async () => {
    const journal = fresh();
    // `Required`: a field added to what is approved must be added here, and kept.
    const approved: Required<NonNullable<InstallRecord["approved"]>> = {
      pack: "itsm",
      version: "1.1",
      modules: ["incident-core"],
      content: "c".repeat(64),
      updates: ["sn_sow 7.1.0"],
      removals: {
        deletions: [
          {
            table: "sys_script",
            sysId: "fb44f61c7063b8ebf489767e236ae1f0",
            version: "1|2026-10-16 06:30:48",
          },
          { table: "sys_ui_related_list", keys: { name: "incident", view: "Default view" } },
        ],
        released: ["sys_script_0ce84229cfb6c310df173a6e5d851caf"],
      },
    };
    await journal.write({ planId: "p", startedAt: "s", steps: [], approved });
    expect((await journal.read())?.approved).toEqual(approved);
  });

  it("keeps the limits that approved the plan (ADR-0082)", async () => {
    const journal = fresh();
    const limits = {
      allow: ["plugins" as const, "settings" as const],
      by: "admin",
      at: "2026-12-24T10:00:00.000Z",
    };
    await journal.write({ planId: "p", startedAt: "s", steps: [], limits });
    expect((await journal.read())?.limits).toEqual(limits);
  });

  // A profile a journal still names must not turn into "every module" (ADR-0084).
  it("leaves out what an install was asked by profile, which no longer exists", async () => {
    const directory = mkdtempSync(join(tmpdir(), "install-journal-"));
    const request = { profile: "core", source: { kind: "none" } };
    const record = { planId: "p", startedAt: "s", steps: [] };
    writeFileSync(join(directory, "install.json"), JSON.stringify({ ...record, request }));
    expect(await new JsonInstallJournal(directory).read()).toEqual(record);
  });

  it("keeps what the install was asked, to continue it with (ADR-0071)", async () => {
    const journal = fresh();
    const request = {
      processes: ["incident"],
      modules: ["incident"],
      source: { kind: "directory" as const, directory: "/clients/acme/data" },
      domain: "TOP/Acme",
      licences: ["itsm-pro"],
    };
    await journal.write({ planId: "p", startedAt: "s", steps: [], request });
    expect((await journal.read())?.request).toEqual(request);
    await journal.write({
      planId: "p",
      startedAt: "s",
      steps: [],
      request: { source: { kind: "demo" } },
    });
    expect((await journal.read())?.request).toEqual({ source: { kind: "demo" } });
  });

  it("reads a journal an older version wrote, without the approved pack", async () => {
    const directory = join(mkdtempSync(join(tmpdir(), "install-")), "pdi");
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, "install.json"),
      JSON.stringify({ planId: "p", startedAt: "s", steps: [] }),
    );
    const record = await new JsonInstallJournal(directory).read();
    expect(record?.planId).toBe("p");
    expect(record?.approved).toBeUndefined();
    expect(record?.request).toBeUndefined();
  });

  it("refuses a journal whose approved pack is malformed", async () => {
    const directory = join(mkdtempSync(join(tmpdir(), "install-")), "pdi");
    mkdirSync(directory, { recursive: true });
    const record = { planId: "p", startedAt: "s", steps: [], approved: { pack: "itsm" } };
    writeFileSync(join(directory, "install.json"), JSON.stringify(record));
    await expect(new JsonInstallJournal(directory).read()).rejects.toThrow();
  });

  it("keeps fields a newer version wrote", async () => {
    const directory = join(mkdtempSync(join(tmpdir(), "install-")), "pdi");
    mkdirSync(directory, { recursive: true });
    const record = { planId: "p", startedAt: "s", steps: [], addedLater: 1 };
    writeFileSync(join(directory, "install.json"), JSON.stringify(record));
    expect(await new JsonInstallJournal(directory).read()).toMatchObject({ addedLater: 1 });
  });

  it("refuses a journal that is not an install record, naming the file and what to do", async () => {
    const directory = join(mkdtempSync(join(tmpdir(), "install-")), "pdi");
    mkdirSync(directory, { recursive: true });
    const journal = new JsonInstallJournal(directory);
    writeFileSync(join(directory, "install.json"), JSON.stringify({ planId: 7, steps: [] }));
    const error = await journal.read().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "invalid-state-file", category: "precondition" });
    expect(String(error)).toContain("install.json");
    expect(Reflect.get(Object(error), "hint")).toContain("install.json");
    writeFileSync(join(directory, "install.json"), "not json");
    await expect(journal.read()).rejects.toMatchObject({ code: "invalid-state-file" });
  });

  it("reports a journal it cannot read instead of finding nothing to recover", async () => {
    const directory = join(mkdtempSync(join(tmpdir(), "install-")), "pdi");
    // A directory where the file should be: readable as neither missing nor a journal.
    mkdirSync(join(directory, "install.json"), { recursive: true });
    const read = new JsonInstallJournal(directory).read();
    await expect(read).rejects.toMatchObject({ code: "unreadable-state-file" });
    await expect(new JsonInstallJournal(directory).read()).rejects.toThrow("install.json");
  });
});
