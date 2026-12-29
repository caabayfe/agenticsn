import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { consoleRecords } from "../../../src/adapters/console/console-records";

const ONE = { host: "127.0.0.1:4170", key: "one" };
const TWO = { host: "127.0.0.1:4171", key: "two" };

describe("where the running console is written down (ADR-0090)", () => {
  let folder = "";
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "snagentic-console-"));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));
  const records = () => consoleRecords(join(folder, "snagentic", "settings.json"));

  it("is one console at a time, beside the settings, and leaves nothing else there", async () => {
    expect(await records().read()).toBeNull();
    expect(await records().claim(ONE)).toBe(true);
    expect(await records().claim(TWO)).toBe(false);
    expect(await records().read()).toEqual(ONE);
    expect(await readdir(join(folder, "snagentic"))).toEqual(["console.json"]);
  });

  it("is forgotten only by the console it names", async () => {
    await records().claim(ONE);
    await records().drop(TWO);
    expect(await records().read()).toEqual(ONE);
    await records().drop(ONE);
    expect(await records().read()).toBeNull();
  });

  it("can be read by the person only", async () => {
    await records().claim(ONE);
    if (process.platform === "win32") return;
    const { mode } = await stat(join(folder, "snagentic", "console.json"));
    expect(mode & 0o777).toBe(0o600);
  });

  it("takes the place of a file it cannot read, or that names another computer", async () => {
    const file = join(folder, "settings.json");
    const beside = consoleRecords(file);
    for (const text of ["{", JSON.stringify({ host: "evil.example:80", key: "x" })]) {
      await writeFile(join(folder, "console.json"), text);
      expect(await beside.read()).toBeNull();
      expect(await beside.claim(ONE)).toBe(true);
      await beside.drop(ONE);
    }
  });
});
