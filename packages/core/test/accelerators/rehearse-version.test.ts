import { describe, expect, it } from "bun:test";
import {
  type BuiltUnit,
  type FluentToolchain,
  type LedgerEntry,
  type SourceVersion,
  unitDigest,
  versionRehearsal,
  withEntries,
} from "@snagentic/core";
import { SI_UNIT, scriptInclude, unitSetup, VERSION } from "../delivery/unit-fixture";
import { memoryToolchain, memoryWorkspace } from "../support/memory-authoring";

// An install plan builds the version in a copy of the workspace's source (ADR-0095).

const signal = new AbortController().signal;
const HELPERS = scriptInclude("Helpers.");
const version = (pack: string): SourceVersion => ({
  pack,
  files: [],
  removed: [],
  rewritten: new Map(),
});

// The workspace put HELPERS on the instance; each copy builds `builds(its versions)`.
function rehearsing(
  builds: (packs: readonly string[]) => readonly BuiltUnit[] | string,
  ledger: Partial<LedgerEntry> = {},
) {
  const context = unitSetup();
  const toolchainOf = (built: readonly BuiltUnit[] | string): FluentToolchain => {
    const units = typeof built === "string" ? [] : built;
    const { chain } = memoryToolchain({ builds: new Map([["source/x_app", units]]) });
    return typeof built === "string"
      ? { ...chain, build: async () => ({ ok: false, message: built }) }
      : chain;
  };
  const copies: string[] = [];
  const closed: string[] = [];
  const rehearsal = versionRehearsal({
    root: "/w",
    instance: "dev",
    copies: {
      copyWith: async (versions) => {
        const root = `/copy/${versions.map((v) => v.pack).join("+")}`;
        copies.push(root);
        return { root, projects: ["source/x_app"], close: async () => void closed.push(root) };
      },
    },
    authoring: (root) => {
      const memory = memoryWorkspace();
      const project = memory.add("x_app", "a".repeat(32));
      const entry = { build: unitDigest(HELPERS), instance: VERSION, losses: [], ...ledger };
      memory.ledgers.set(project.path, withEntries(new Map(), "dev", new Map([[SI_UNIT, entry]])));
      const packs = root.replace("/copy/", "").split("+");
      return { workspace: memory.workspace, toolchain: toolchainOf(builds(packs)) };
    },
    reader: context.deps.reader,
    decodeCapture: () => null,
  });
  return { rehearsal, copies, closed };
}

describe("building a version beside the workspace", () => {
  it("compares it with what the workspace put on the instance, and removes the copy", async () => {
    const { rehearsal, copies, closed } = rehearsing(() => [HELPERS]);
    const facts = await rehearsal.compare(version("itsm"), [], signal);
    expect(facts.built.map((b) => b.change)).toEqual(["same"]);
    expect(facts.problems).toEqual([]);
    expect(copies).toEqual(["/copy/itsm"]);
    expect(closed).toEqual(copies);
  });

  it("builds it with the other installed modules too, only when something would go", async () => {
    const moved = rehearsing((packs) => (packs.includes("ai") ? [HELPERS] : []));
    const facts = await moved.rehearsal.compare(version("itsm"), [version("ai")], signal);
    expect(facts.deletions).toEqual([]);
    expect(facts.problems).toEqual([]);
    expect(moved.copies).toEqual(["/copy/itsm", "/copy/itsm+ai"]);
    expect(moved.closed).toEqual(moved.copies);

    const nothing = rehearsing(() => [HELPERS]);
    await nothing.rehearsal.compare(version("itsm"), [version("ai")], signal);
    expect(nothing.copies).toEqual(["/copy/itsm"]);
  });

  it("names the client's own record, adopted and then taken out of the source", async () => {
    const { rehearsal } = rehearsing(() => [], { adopted: true });
    const facts = await rehearsal.compare(version("itsm"), [], signal);
    expect(facts.deletions).toEqual([]);
    expect(facts.problems).toMatchObject([{ kind: "record" }]);
    expect(facts.problems[0]?.reason).toStartWith(`${SI_UNIT}: its definition was removed`);
  });

  it("says which project does not build, and still removes the copy", async () => {
    const { rehearsal, closed } = rehearsing(() => "no such table");
    const facts = await rehearsal.compare(version("itsm"), [], signal);
    expect(facts.problems).toEqual([
      {
        kind: "build",
        reason: "source/x_app does not build with this version: no such table",
      },
    ]);
    expect(closed).toEqual(["/copy/itsm"]);
  });
});
