import { describe, expect, it } from "bun:test";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { runForBytes, runProcess } from "../../src/adapters/run-process";

const script = (code: string) => [process.execPath, "-e", code];

describe("running another program", () => {
  it("answers its exit code and all it wrote", async () => {
    const code =
      'process.stdout.write("out é"); process.stderr.write("err"); process.exitCode = 3;';
    expect(await runProcess(script(code))).toEqual({ exitCode: 3, stdout: "out é", stderr: "err" });
  });

  it("gives it its folder, its input and the added environment", async () => {
    const code =
      'process.stdout.write([process.cwd(), process.env.EXTRA, await Bun.stdin.text()].join("|"));';
    const cwd = realpathSync(tmpdir());
    const { stdout } = await runProcess(script(code), { cwd, env: { EXTRA: "yes" }, input: "in" });
    expect(stdout).toBe(`${cwd}|yes|in`);
  });

  it("never passes an instance credential on, not even one the caller adds", async () => {
    const code = "process.stdout.write(JSON.stringify(process.env));";
    const { stdout } = await runProcess(script(code), { env: { SNAGENTIC_DEV_PASSWORD: "x1y2" } });
    expect(stdout).not.toContain("x1y2");
  });

  it("answers bytes unchanged", async () => {
    const code = "process.stdout.write(new Uint8Array([0, 255, 10]));";
    expect([...(await runForBytes(script(code))).stdout]).toEqual([0, 255, 10]);
  });

  it("stops the program when it is cancelled", async () => {
    const signal = AbortSignal.timeout(50);
    const { exitCode } = await runProcess(script("setInterval(() => {}, 1000);"), { signal });
    expect(exitCode).not.toBe(0);
  });

  it("fails when the program does not exist", async () => {
    await expect(runProcess(["snagentic-no-such-program"])).rejects.toThrow();
  });
});
