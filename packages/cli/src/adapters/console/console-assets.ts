import { join } from "node:path";

// Defined by the release build (scripts/build.ts): the binary holds the console's page in an
// entry point of its own, loaded only by `snagentic ui`. Run from source, the page is bundled
// from packages/console.
declare const SNAGENTIC_EMBEDDED_CONSOLE: boolean | undefined;

export const EMBEDDED_CONSOLE_ENTRY = "console-page";

// The page's files by the name the console serves them under.
type ConsoleAssets = Readonly<Record<string, string>>;

// The page as the console serves it: the document, its styles, and its script bundled for the
// browser. The release build and a run from source both make it here.
export async function collectConsoleAssets(directory: string): Promise<ConsoleAssets> {
  const page = join(directory, "page");
  const built = await Bun.build({
    entrypoints: [join(page, "main.ts")],
    target: "browser",
    format: "esm",
    minify: true,
  });
  const styles = ["app.css", "story.css"].map((name) => Bun.file(join(page, name)).text());
  const [script] = built.outputs;
  if (!built.success || script === undefined) {
    throw new Error(`the console's page does not build: ${built.logs.join("; ")}`);
  }
  return {
    "index.html": await Bun.file(join(page, "index.html")).text(),
    "app.css": (await Promise.all(styles)).join("\n"),
    "app.js": await script.text(),
  };
}

const isAssets = (value: unknown): value is ConsoleAssets =>
  typeof value === "object" &&
  value !== null &&
  "index.html" in value &&
  Object.values(value).every((text) => typeof text === "string");

export async function loadEmbeddedConsole(
  load: (specifier: string) => Promise<unknown> = (specifier) => import(specifier),
): Promise<ConsoleAssets> {
  // A computed specifier, so the bundler keeps the page out of the main program.
  const module = await load(["./", EMBEDDED_CONSOLE_ENTRY, ".js"].join(""));
  const assets =
    typeof module === "object" && module !== null && "assets" in module ? module.assets : undefined;
  if (!isAssets(assets)) throw new Error("the embedded console page is incomplete");
  return assets;
}

// This file is packages/cli/src/adapters/console/: four levels below packages/.
const fromSource = (): Promise<ConsoleAssets> =>
  collectConsoleAssets(join(import.meta.dir, "../../../../console"));

export const loadConsoleAssets = (): Promise<ConsoleAssets> =>
  typeof SNAGENTIC_EMBEDDED_CONSOLE === "undefined" ? fromSource() : loadEmbeddedConsole();
