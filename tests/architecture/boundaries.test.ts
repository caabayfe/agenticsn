import { describe, expect, it } from "bun:test";
import { checkArchitecture } from "../../scripts/arch";

const FIXTURES = "tests/fixtures/arch/packages";

async function rulesBrokenBy(file: string): Promise<string[]> {
  const report = await fixtureReport;
  return report.violations
    .filter((violation) => violation.from === `${FIXTURES}/${file}`)
    .map((violation) => violation.rule.name);
}

const fixtureReport = checkArchitecture([FIXTURES]);

describe("architecture boundaries", () => {
  it("forbids kernel code from importing Node built-ins", async () => {
    expect(await rulesBrokenBy("core/src/kernel/impure.ts")).toContain(
      "kernel-and-domain-are-pure",
    );
  });

  it("forbids domain code from importing Bun built-ins", async () => {
    expect(await rulesBrokenBy("core/src/sync/domain/uses-bun.ts")).toContain(
      "kernel-and-domain-are-pure",
    );
  });

  it("forbids kernel code from importing npm packages other than @noble/hashes", async () => {
    expect(await rulesBrokenBy("core/src/kernel/uses-npm.ts")).toContain(
      "kernel-and-domain-are-pure",
    );
  });

  it("forbids the core package from depending on the cli package", async () => {
    expect(await rulesBrokenBy("core/src/kernel/uses-cli.ts")).toContain(
      "core-does-not-depend-on-cli",
    );
  });

  it("forbids a rule or agent pack from importing anything but itself and the ESLint rule API", async () => {
    expect(await rulesBrokenBy("rules-basic/src/impure.ts")).toContain("packs-are-pure");
    expect(await rulesBrokenBy("rules-basic/src/index.ts")).toEqual([]);
    expect(await rulesBrokenBy("agent-packs/src/impure.ts")).toContain("packs-are-pure");
  });

  it("forbids the use-case registry from importing adapters", async () => {
    expect(await rulesBrokenBy("cli/src/registry/uses-adapter.ts")).toContain(
      "interfaces-do-not-import-adapters",
    );
  });

  it("forbids the console's server side from importing adapters (ADR-0071)", async () => {
    expect(await rulesBrokenBy("cli/src/console/uses-adapter.ts")).toContain(
      "interfaces-do-not-import-adapters",
    );
  });

  it("lets the console's page import the product's types, and nothing else of it (ADR-0071)", async () => {
    expect(await rulesBrokenBy("console/src/uses-product.ts")).toContain(
      "console-page-holds-no-product-code",
    );
    expect(await rulesBrokenBy("console/src/uses-types.ts")).toEqual([]);
  });

  it("forbids importing another package's internals", async () => {
    expect(await rulesBrokenBy("cli/src/deep.ts")).toContain("no-deep-imports-across-packages");
  });

  it("forbids circular dependencies", async () => {
    expect(await rulesBrokenBy("core/src/kernel/cycle-a.ts")).toContain("no-circular");
  });

  it("forbids a core context from reaching into another context's internals", async () => {
    expect(await rulesBrokenBy("core/src/sync/application/reaches-in.ts")).toContain(
      "contexts-meet-through-their-index",
    );
  });

  it("lets a core context use another context's index, the kernel and its own internals", async () => {
    expect(await rulesBrokenBy("core/src/sync/application/uses-api.ts")).toEqual([]);
    expect(await rulesBrokenBy("core/src/sync/application/uses-own-domain.ts")).toEqual([]);
  });

  it("forbids the domain code of an accelerators part from importing Bun built-ins", async () => {
    expect(await rulesBrokenBy("core/src/accelerators/pack/domain/uses-bun.ts")).toContain(
      "kernel-and-domain-are-pure",
    );
  });

  it("lets a part of accelerators use only itself and the parts before it (ADR-0083)", async () => {
    expect(await rulesBrokenBy("core/src/accelerators/pack/domain/reaches-up.ts")).toEqual([
      "accelerators-pack-uses-no-later-part",
    ]);
    expect(await rulesBrokenBy("core/src/accelerators/run/application/uses-pack.ts")).toEqual([]);
  });

  it("accepts kernel code that only depends on itself", async () => {
    expect(await rulesBrokenBy("core/src/kernel/clean.ts")).toEqual([]);
  });

  it("analyses the real packages and finds no violations", async () => {
    const report = await checkArchitecture(["packages"]);
    expect(report.modulesCruised).toBeGreaterThan(0);
    expect(report.violations).toEqual([]);
  });
});
