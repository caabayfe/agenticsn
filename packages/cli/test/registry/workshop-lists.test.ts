import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listsWorld } from "../../../core/test/support/lists-world";
import { workshopTools } from "../../src/adapters/accelerators/workshop-tools";
import { runGit } from "../../src/adapters/git/run-git";
import { JsonSettingsStore } from "../../src/adapters/settings/json-settings-store";
import { readXlsx } from "../../src/adapters/xlsx/read-xlsx";
import { writeXlsx } from "../../src/adapters/xlsx/write-xlsx";
import { executeUseCase } from "../../src/registry/execute";
import type { UseCase } from "../../src/registry/use-case";
import { workshopCompare } from "../../src/registry/workshop-compare";
import { workshopExport } from "../../src/registry/workshop-export";
import { workshopImport } from "../../src/registry/workshop-import";
import { workshopLoad } from "../../src/registry/workshop-load";
import { workshopSave } from "../../src/registry/workshop-save";
import { instanceWorkspace } from "../support/instance-workspace";

// A client's lists as Excel files, compared with their instance and added to it (ADR-0092).

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const PEOPLE = "ana\tana@example.com\t\nadmin\tother@example.com\t";

async function computer(there: Record<string, Record<string, string>[]> = {}) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "snagentic-lists-")));
  temporary.push(home);
  const { deps, tables, posted, refuse } = listsWorld();
  const { context: instance } = await instanceWorkspace({
    sys_user: [{ sys_id: "u1", user_name: "admin", email: "admin@example.com" }],
    ...there,
  });
  const open = instance.connections.openForWrite;
  const now = { second: 7 };
  const imports = { available: true };
  const context = {
    ...instance,
    packs: deps.packs,
    settings: { ...instance.settings, store: new JsonSettingsStore(join(home, "settings.json")) },
    workshop: workshopTools,
    packWorkspace: (...at: Parameters<typeof instance.packWorkspace>) => ({
      ...instance.packWorkspace(...at),
      installedModules: async () => [{ module: "base", report: "r1" }],
    }),
    inventory: { read: async () => [] },
    connections: {
      ...instance.connections,
      openForWrite: (...at: Parameters<typeof open>) => ({
        ...open(...at),
        ...(imports.available ? { imports: deps.importer } : {}),
      }),
    },
    host: { ...instance.host, home },
    clock: () => new Date(2027, 0, 5, 9, 8, now.second),
  };
  const run = async (useCase: UseCase, input: object = {}) => {
    const client = { pack: "mini", client: "Acme" };
    const { output, exitCode } = await executeUseCase(useCase, { ...client, ...input }, context);
    return { output, exitCode, text: useCase.render(useCase.output.parse(output), "text") };
  };
  await run(workshopSave as never, { list: "People", rows: PEOPLE });
  return { home, now, imports, tables, posted, refuse, run };
}

describe("a client's lists as Excel files", () => {
  it("are written as a new file, and taken back once the person has seen what changes", async () => {
    const { home, run } = await computer();
    const made = await run(workshopExport as never, { to: home });
    const path = join(home, "Acme - Everything.xlsx");
    expect(made.output).toMatchObject({ path, content: null, rows: 2 });
    expect(made.text).toContain(`${path}: People, Teams`);
    await expect(run(workshopExport as never, { to: home })).rejects.toThrow("is there already");

    const sheets = readXlsx(new Uint8Array(await readFile(path))).filter(
      (s) => s.name === "People",
    );
    const rows = [...(sheets[0]?.rows ?? []), ["eva", "eva@example.com"]];
    const columns = (rows[0] ?? []).map((label) => ({ label, width: null, choices: null }));
    const filled = join(home, "filled.xlsx");
    await writeFile(filled, writeXlsx([{ name: "People", columns, rows: rows.slice(1) }]));
    const seen = await run(workshopImport as never, { workbook: filled });
    expect(seen.text).toBe(
      "People is People: 1 new, 0 changed, 2 the same\nnothing was kept: add --take to keep these rows",
    );
    const kept = await run(workshopImport as never, { workbook: filled, take: true });
    expect(kept.text).toContain("kept in ");
    const again = await run(workshopExport as never, { inline: true, list: "People" });
    expect(again.output).toMatchObject({ path: null, rows: 3 });
    const content = Buffer.from(String(again.output["content"]), "base64");
    expect(readXlsx(new Uint8Array(content))[1]?.rows.at(-1)).toEqual(["eva", "eva@example.com"]);
    const inline = await run(workshopImport as never, { content: content.toString("base64") });
    expect(inline.text).toContain("0 new, 0 changed, 3 the same");
  });

  it("are never written in a git repository", async () => {
    const { home, run } = await computer();
    await runGit(["init", "--quiet"], home);
    await expect(run(workshopExport as never, { to: home })).rejects.toThrow("git repository");
  });

  it("take rows copied from a sheet, with the match the person corrected", async () => {
    const { run } = await computer();
    const rows = "Login\tEmail\neva\teva@example.com";
    const seen = await run(workshopImport as never, { list: "People", rows });
    expect(seen.text).toContain("it has no User ID, Manager");
    const match = JSON.stringify([
      { sheet: "Pasted rows", list: "People", columns: { Login: "User ID" } },
    ]);
    const { output } = await run(workshopImport as never, { list: "People", rows, match });
    expect(output).toMatchObject({ sheets: [{ added: 1, missing: ["Manager"] }], client: null });
  });

  it("refuse what they cannot tell", async () => {
    const { home, run } = await computer();
    const take = (input: object) => run(workshopImport as never, input);
    await expect(take({ workbook: join(home, "no.xlsx") })).rejects.toThrow("there is no file");
    await expect(take({ rows: "x" })).rejects.toThrow("a --list with its --rows");
    await expect(take({})).rejects.toThrow("give the client's workbook");
    await expect(take({ list: "People", rows: "x", match: "{" })).rejects.toThrow("JSON list");
    await expect(take({ content: "aGVsbG8=" })).rejects.toMatchObject({
      code: "workbook-unreadable",
    });
  });
});

describe("a client's lists and their instance", () => {
  it("are compared, and then only what is new is added", async () => {
    const { home, posted, run } = await computer();
    const compared = await run(workshopCompare as never, { instance: "pdi" });
    expect(compared.output).toMatchObject({
      instance: "pdi",
      lists: [
        { name: "People", kind: "add", given: 2, adds: ["ana"], there: 1 },
        {},
        {},
        {},
        {},
        {},
      ],
    });
    expect(compared.text).toBe(
      "Acme on pdi:\nPeople: 1 new, 1 already there, 0 left to a person, 0 to answer or correct",
    );
    expect(posted).toEqual([]);

    const loaded = await run(workshopLoad as never, { instance: "pdi", confirm: true });
    expect(posted).toEqual(["u_user: ana / ana@example.com"]);
    const folder = join(home, "snagentic-clients", "Acme", "mini-added-2027-01-05-090807");
    expect(loaded).toMatchObject({ exitCode: 0, output: { records: 1, folder, complete: true } });
    expect(loaded.text).toContain("Acme on pdi: 1 record(s) added\nPeople: 1 added");
    expect(await readFile(join(folder, "added.csv"), "utf8")).toContain('"sys_user","ana",');
  });

  it("ask before somebody who is there joins a new team, and take a yes by name", async () => {
    const { now, posted, run } = await computer();
    const give = (list: string, rows: string) =>
      run(workshopSave as never, { list, rows, replace: true });
    await give("Teams", "Field\tadmin\t");
    await give("Members", "Field\tadmin\nField\tana");
    const members = ({ output }: { output: unknown }) =>
      (output as { lists: { name: string }[] }).lists.find((l) => l.name === "Members");
    const asked = await run(workshopCompare as never, { instance: "pdi" });
    const join = { id: "Field / admin", name: "Field / admin", person: "admin" };
    expect(members(asked)).toMatchObject({
      adds: ["Field / ana"],
      joins: [{ ...join, confirmed: false }],
    });
    expect(asked.text).toContain(
      'joins a new team? admin is in ServiceNow already and would get its access. To say yes: --joins "Field / admin"',
    );
    const yes = { instance: "pdi", joins: ["Field / admin"] };
    expect(members(await run(workshopCompare as never, yes))).toMatchObject({
      adds: ["Field / admin", "Field / ana"],
      joins: [{ ...join, confirmed: true }],
    });

    const some = await run(workshopLoad as never, { instance: "pdi", confirm: true });
    expect(members(some)).toMatchObject({ added: ["Field / ana"], waiting: 1 });
    expect(some.text).toContain("Members: 1 waiting for an answer or a correction");
    posted.length = 0;
    now.second += 1;
    await run(workshopLoad as never, { ...yes, confirm: true });
    expect(posted).toContain("u_member: Field / admin");
  });

  it("say what ServiceNow did not take", async () => {
    const { refuse, run } = await computer();
    refuse.add("ana");
    const { output, exitCode, text } = await run(workshopLoad as never, {
      instance: "pdi",
      confirm: true,
    });
    expect(output).toMatchObject({ records: 0, folder: null, complete: false });
    expect(exitCode).toBe(1);
    expect(text).toContain("not taken: People, ana: ");
    expect(text).toContain("not complete");
  });

  it("name every row that is not simply new, with what a person does about it", async () => {
    const { posted, run } = await computer({
      sys_user_group: [{ sys_id: "g1", name: "Network" }],
    });
    const give = (list: string, rows: string) =>
      run(workshopSave as never, { list, rows, replace: true });
    await give("People", "ana\tana@example.com\t\nroot\tadmin@example.com\t\nleo\tnowhere\t");
    await give("Teams", "Network\tana\t");
    await give("Members", "Network\tana");
    const { text } = await run(workshopCompare as never, { instance: "pdi" });
    expect(text).toContain("People: 1 new, 0 already there, 0 left to a person, 2 to answer or");
    expect(text).toContain("  the same person? root has the email of admin");
    expect(text).toContain("  to correct: row 3, leo: ");
    const why = "Network is a team the client already has: joining it gives its access";
    expect(text).toContain(`  left to a person: Network / ana: ${why}`);

    const loaded = await run(workshopLoad as never, { instance: "pdi", confirm: true });
    expect(posted).toEqual(["u_user: ana / ana@example.com"]);
    expect(loaded.text).toContain(`  left to a person: Members, Network / ana: ${why}`);
    expect(loaded.text).toContain("People: 2 waiting for an answer or a correction");
  });

  it("say why a list is not added there, and refuse a connection that cannot load", async () => {
    const { run, imports } = await computer();
    await run(workshopSave as never, { list: "Targets", rows: "P1 in 4 hours" });
    const { text } = await run(workshopCompare as never, { instance: "pdi" });
    expect(text).toContain("Targets: 1 not added, an install changes it");
    imports.available = false;
    await expect(run(workshopLoad as never, { instance: "pdi", confirm: true })).rejects.toThrow(
      "cannot load data through import sets",
    );
  });
});
