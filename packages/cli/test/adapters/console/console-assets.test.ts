import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import {
  collectConsoleAssets,
  loadConsoleAssets,
  loadEmbeddedConsole,
} from "../../../src/adapters/console/console-assets";

const PAGE = join(import.meta.dir, "../../../../console");

describe("the console's page as the binary carries it (ADR-0071)", () => {
  it("is a document, its styles and one script bundled for the browser", async () => {
    const assets = await collectConsoleAssets(PAGE);
    expect(Object.keys(assets).sort()).toEqual(["app.css", "app.js", "index.html"]);
    expect(assets["index.html"]).toContain('<script type="module" src="/app.js"></script>');
    expect(assets["index.html"]).toContain('<link rel="stylesheet" href="/app.css">');
    expect(assets["app.js"]).toContain("/api/runs");
  });

  it("holds nothing of the product: the page imports its types only", async () => {
    const script = (await collectConsoleAssets(PAGE))["app.js"] ?? "";
    // A page of screens, not a program with the registry in it. The names below are what catch
    // product code; the size leaves room for what the page itself draws (ADR-0074).
    expect(script.length).toBeLessThan(120_000);
    for (const product of ["executeUseCase", "defineUseCase", "ZodObject", "sys_update_set"]) {
      expect(script).not.toContain(product);
    }
  });

  it("loads nothing from anywhere but the console, and runs no script of its own in the page", async () => {
    const { "index.html": document = "", "app.css": styles = "" } =
      await collectConsoleAssets(PAGE);
    expect(document).not.toMatch(/https?:\/\//);
    expect(styles).not.toMatch(/url\(|@import/);
    expect(document.match(/<script/g)).toHaveLength(1);
    expect(document).not.toMatch(/ on[a-z]+=|style=/);
  });

  it("bundles the page when run from source", async () => {
    expect(Object.keys(await loadConsoleAssets()).sort()).toEqual([
      "app.css",
      "app.js",
      "index.html",
    ]);
  });

  it("reads the page the binary embeds, and refuses one that is incomplete", async () => {
    const assets = { "index.html": "<!doctype html>", "app.js": "" };
    const seen: string[] = [];
    const loaded = await loadEmbeddedConsole(async (specifier) => {
      seen.push(specifier);
      return { assets };
    });
    expect(loaded).toEqual(assets);
    expect(seen).toEqual(["./console-page.js"]);
    // Run from source, there is no embedded page to read.
    await expect(loadEmbeddedConsole()).rejects.toThrow();
    for (const broken of [
      {},
      { assets: { "app.js": "" } },
      { assets: { "index.html": 1 } },
      null,
    ]) {
      await expect(loadEmbeddedConsole(async () => broken)).rejects.toThrow(
        "the embedded console page is incomplete",
      );
    }
  });
});
