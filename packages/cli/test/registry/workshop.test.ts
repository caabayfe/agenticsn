import { afterEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryPacks } from "../../../core/test/support/memory-packs";
import { workshopFiles } from "../../../core/test/support/workshop-pack";
import { clientFolders } from "../../src/adapters/accelerators/client-folders";
import { CsvDataTemplates, copiedCells } from "../../src/adapters/accelerators/csv-data-templates";
import { runGit } from "../../src/adapters/git/run-git";
import { JsonSettingsStore } from "../../src/adapters/settings/json-settings-store";
import { executeUseCase } from "../../src/registry/execute";
import type { UseCaseContext } from "../../src/registry/use-case";
import { workshopFinish } from "../../src/registry/workshop-finish";
import { workshopSave } from "../../src/registry/workshop-save";
import { workshopShow } from "../../src/registry/workshop-show";
import { FAKE_CONTEXT } from "../support/fakes";

// The workshop commands with the clients' folders on a real disk (ADR-0091).

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function computer() {
  const home = await realpath(await mkdtemp(join(tmpdir(), "snagentic-workshop-")));
  temporary.push(home);
  const file = join(home, "settings.json");
  const context: UseCaseContext = {
    ...FAKE_CONTEXT,
    packs: memoryPacks({ mini: workshopFiles() }),
    settings: { ...FAKE_CONTEXT.settings, store: new JsonSettingsStore(file) },
    dataTemplates: new CsvDataTemplates(),
    workshop: { ...FAKE_CONTEXT.workshop, clients: clientFolders, copiedCells },
    host: { ...FAKE_CONTEXT.host, cwd: home, home },
    clock: () => new Date(2027, 0, 5, 9, 8, 7),
  };
  const client = { pack: "mini", client: "Acme" };
  const save = async (change: object = {}) => {
    const { output, exitCode } = await executeUseCase(
      workshopSave,
      { ...client, ...change },
      context,
    );
    expect(exitCode).toBe(0);
    return { output, text: workshopSave.render(workshopSave.output.parse(output), "text") };
  };
  const show = async (named: object = client) => {
    const { output, exitCode } = await executeUseCase(workshopShow, named, context);
    expect(exitCode).toBe(0);
    return { output, text: workshopShow.render(workshopShow.output.parse(output), "text") };
  };
  const finish = async (more: object = {}) => {
    const { output, exitCode } = await executeUseCase(
      workshopFinish,
      { ...client, ...more },
      context,
    );
    expect(exitCode).toBe(0);
    return { output, text: workshopFinish.render(workshopFinish.output.parse(output), "text") };
  };
  return { home, file, save, show, finish, folder: join(home, "snagentic-clients") };
}

const answer = (question: string, said: string, value = "") => ({ question, answer: said, value });

describe("the files made for an install", () => {
  it("are listed with their client and day, the newest first, and only this accelerator's", async () => {
    const { save, show, finish, folder } = await computer();
    const made = async () => (await show({ pack: "mini" })).output["made"];
    expect(await made()).toEqual([]);
    await save({ leaveOut: "incident" });
    for (const [question, said, value] of [
      ["K1", "yes", ""],
      ["S2", "provided", "Desk"],
    ] as const) {
      await save(answer(question, said, value));
    }
    await save({ list: "People", rows: "ana\tana@example.com" });
    await save({ list: "Teams", rows: "Desk\tana\tNo" });
    await finish({ acceptDefaults: true });
    const older = join(folder, "Acme", "mini-install-2026-12-31-101500");
    await mkdir(older);
    for (const other of ["other-install-2027-01-05-090807", "mini-install-notes"]) {
      await mkdir(join(folder, "Acme", other));
    }
    await writeFile(join(folder, "Acme", "mini-install-2027-01-01-000000"), "a file");
    expect(await made()).toEqual([
      {
        client: "Acme",
        at: "2027-01-05 09:08",
        folder: join(folder, "Acme", "mini-install-2027-01-05-090807"),
      },
      { client: "Acme", at: "2026-12-31 10:15", folder: older },
    ]);
  });
});

describe("workshop", () => {
  it("starts a client in a folder of their own, and lists them", async () => {
    const { save, show, folder } = await computer();
    const before = await show({ pack: "mini" });
    expect(before.output).toMatchObject({ title: "Mini workshop", folder, clients: [] });
    expect(before.text).toContain("no client yet");
    const started = await save();
    expect(started.output).toMatchObject({ client: "Acme", decided: 0 });
    expect(await readdir(join(folder, "Acme"))).toEqual(["mini-workshop.json"]);
    // A folder without answers, or a file, is no client.
    await mkdir(join(folder, "Other"));
    await writeFile(join(folder, "notes.txt"), "");
    const after = await show({ pack: "mini" });
    expect(after.output).toMatchObject({ clients: ["Acme"], client: null });
    expect(after.text).toContain("clients: Acme");
  });

  it("keeps an answer, and rows copied from a spreadsheet, with what is wrong in them", async () => {
    const { save, show } = await computer();
    const kept = await save({ ...answer("I2", "change", "10"), comment: "Audit" });
    expect(kept.text).toContain("Incident (incident): 1 of 8 decided");
    await save({ list: "People", rows: 'Email\tUser ID\nana@acme.com\t"ana.ruiz"\nno\tleo\n' });
    const shown = await show();
    expect(shown.text).toContain("People, row 2: Email is not an email address");
    await save({ list: "People", row: 2 });
    const { output } = await save({ list: "People", rows: "leo\tleo@acme.com" });
    expect(output).toMatchObject({
      lists: [
        {
          rows: [
            ["ana.ruiz", "ana@acme.com"],
            ["leo", "leo@acme.com"],
          ],
        },
        {},
        {},
        {},
        {},
      ],
    });
  });

  it("leaves a session out, and brings it back", async () => {
    const { save } = await computer();
    const out = await save({ leaveOut: "incident" });
    expect(out.output).toMatchObject({ asked: 5 });
    expect((await save({ bringBack: "incident" })).output).toMatchObject({ asked: 13 });
  });

  it("refuses a change it cannot tell", async () => {
    const { save } = await computer();
    await expect(save({ question: "I2" })).rejects.toThrow("its --answer");
    await expect(save({ rows: "x" })).rejects.toThrow("their --list");
    await expect(save({ list: "People" })).rejects.toThrow("the --rows");
    await expect(save({ list: "People", row: 1, replace: true })).rejects.toThrow("not both");
    await expect(save({ leaveOut: "incident", bringBack: "incident" })).rejects.toThrow("not both");
  });

  it("makes the install's files once nothing is open, in a new folder each time", async () => {
    const { save, finish, folder } = await computer();
    await save({ leaveOut: "incident" });
    await save(answer("K1", "yes"));
    await save({ list: "People", rows: "ana.ruiz\tana@acme.com" });
    await save({ list: "Teams", rows: "Desk\tana.ruiz\tYes" });
    await save(answer("S2", "provided", "Desk"));
    await expect(finish()).rejects.toMatchObject({ code: "workshop-open" });
    expect(await readdir(join(folder, "Acme"))).toEqual(["mini-workshop.json"]);

    const finished = await finish({ acceptDefaults: true });
    const made = join(folder, "Acme", "mini-install-2027-01-05-090807");
    expect(finished.output).toMatchObject({ folder: made, silent: ["S3", "S4"] });
    expect(finished.text).toContain("nothing is left to do by hand");
    expect(finished.text).toContain("our default was taken, unanswered: S3, S4");
    expect(await readFile(join(made, "user.csv"), "utf8")).toContain("ana.ruiz,ana@acme.com");
    expect(await readFile(join(made, "decisions.md"), "utf8")).toContain("Acme");
    // The same second again: a folder that exists is never written into.
    await expect(finish({ acceptDefaults: true })).rejects.toThrow();
  });

  it("keeps the answers where the person said, and never in a git repository", async () => {
    const { home, file, save } = await computer();
    const data = join(home, "clients");
    await mkdir(data);
    await writeFile(file, JSON.stringify({ version: 1, folders: { data } }));
    expect((await save()).output).toMatchObject({ file: join(data, "Acme", "mini-workshop.json") });
    await runGit(["init", "--quiet"], data);
    await expect(save()).rejects.toThrow("inside a git repository");
  });

  it("says which file it cannot read, and leaves it as it is", async () => {
    const { save, show, folder } = await computer();
    await save();
    const broken = join(folder, "Acme", "mini-workshop.json");
    await writeFile(broken, "{ not json");
    await expect(show()).rejects.toThrow(broken);
    expect(await readFile(broken, "utf8")).toBe("{ not json");
  });

  it("keeps the words a story uses, and refuses what is not one", async () => {
    const { save } = await computer();
    await expect(save({ words: ["Email"] })).rejects.toThrow("a word is given as name=text");
    await expect(save({ words: ["service=Email"] })).rejects.toThrow("no story uses the word");
    await expect(save({ question: "I2", offer: "1 day" })).rejects.toThrow("no story asks I2");
    await expect(save({ offer: "1 day" })).rejects.toThrow("saved with its --question");
  });
});
