import { afterEach, describe, expect, it } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PackSource } from "@snagentic/core";
import { runGitOrThrow } from "../../src/adapters/git/run-git";
import { executeUseCase } from "../../src/registry/execute";
import { validate } from "../../src/registry/validate";
import { instanceWorkspace } from "../support/instance-workspace";
import { SDK_BUILD_TIMEOUT } from "../support/sdk-contract";

// validate --pack: a module's jobs are checked against the kind module.yaml declares for each
// (ADR-0066, jobs by risk), as the pack's CI gate runs it.
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

const PROJECT = "source/x_acme_app";
const JOB = "ACC action: switch on";
const job = (script: string) => `import { Record } from '@servicenow/sdk/core'

Record({
    $id: Now.ID['switch-on'],
    table: 'sysauto_script',
    data: {
        name: '${JOB}',
        run_type: 'on_demand',
        active: true,
        script: ${JSON.stringify(script)},
    },
})
`;

// A pack whose one module runs the job as a settings job (format 2, manifests as JSON).
const PACKS: PackSource = {
  ids: async () => ["acme"],
  files: async (id) =>
    id !== "acme"
      ? new Map()
      : new Map([
          [
            "accelerator.yaml",
            JSON.stringify({ id: "acme", version: "0.1.0", requires: { snagentic: ">=2.0.0" } }),
          ],
          [
            "modules/ai/module.yaml",
            JSON.stringify({
              label: "Acme: AI",
              components: [],
              actions: [{ "run-job": { job: JOB, kind: "settings", note: "switches it on" } }],
            }),
          ],
        ]),
  parse: (text) => JSON.parse(text),
};

async function workspace(script: string) {
  const ws = await instanceWorkspace({});
  cleanups.push(ws.cleanup);
  const write = async (path: string, content: string) => {
    await mkdir(join(ws.root, path, ".."), { recursive: true });
    await writeFile(join(ws.root, path), content);
  };
  await write(
    `${PROJECT}/now.config.json`,
    '{ "scope": "x_acme_app", "scopeId": "24585a3c3484e481f8994b3c68c5d588", "type": "configuration" }\n',
  );
  await write(
    `${PROJECT}/package.json`,
    '{ "name": "x-acme-app", "version": "0.0.1", "private": true }\n',
  );
  const git = (...args: string[]) =>
    runGitOrThrow(["-c", "user.name=t", "-c", "user.email=t@t", ...args], ws.root);
  await git("add", ".");
  await git("commit", "-qm", "project");
  await write(`${PROJECT}/src/fluent/job.now.ts`, job(script));
  return { ...ws, context: { ...ws.context, packs: PACKS } };
}

// The job rules' findings only: the workspace's other findings (its uncommitted keys) are
// validate's own tests.
const jobFindings = (output: unknown) =>
  validate.output.parse(output).findings.filter((f) => f.ruleId.startsWith("SN-MNT-02"));

describe("validate --pack", () => {
  it(
    "refuses a settings job that writes business records, and passes it without the pack",
    async () => {
      const { context } = await workspace(
        "var gr = new GlideRecord('incident'); gr.initialize(); gr.insert();",
      );
      const checked = await executeUseCase(validate, { pack: "acme" }, context);
      expect(checked.output).toMatchObject({ passed: false });
      expect(jobFindings(checked.output)).toMatchObject([
        { ruleId: "SN-MNT-020", severity: "block", message: expect.stringContaining("'incident'") },
      ]);
      const unchecked = await executeUseCase(validate, {}, context);
      expect(jobFindings(unchecked.output)).toEqual([]);
    },
    SDK_BUILD_TIMEOUT,
  );

  it(
    "passes a settings job that only sets a property",
    async () => {
      const { context } = await workspace("gs.setProperty('x_acme_app.on', 'true');");
      const { output } = await executeUseCase(validate, { pack: "acme" }, context);
      expect(jobFindings(output)).toEqual([]);
    },
    SDK_BUILD_TIMEOUT,
  );
});
