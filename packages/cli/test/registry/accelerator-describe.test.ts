import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DirectoryPackSource } from "../../src/adapters/accelerators/directory-pack-source";
import { MarkdownSheetReader } from "../../src/adapters/accelerators/markdown-sheet-reader";
import { acceleratorDescribe } from "../../src/registry/accelerator-describe";
import { executeUseCase } from "../../src/registry/execute";
import { FAKE_CONTEXT } from "../support/fakes";

const SHEET = [
  "# incident",
  "",
  "> A new incident reaches the **right** team.",
  "",
  "## 1. Purpose",
  "",
  "- Routing by `service`.",
  "",
].join("\n");

// A pack on disk with a sheet for one of its two modules and none of its own.
function context() {
  const root = mkdtempSync(join(tmpdir(), "snagentic-sheets-"));
  const pack = join(root, "itsm");
  for (const module of ["incident", "bare"]) {
    mkdirSync(join(pack, "modules", module), { recursive: true });
    writeFileSync(join(pack, "modules", module, "module.yaml"), `label: "ITSM: ${module}"\n`);
  }
  writeFileSync(
    join(pack, "accelerator.yaml"),
    'id: itsm\nversion: 0.3.0\nrequires:\n  snagentic: ">=2.1.0"\n',
  );
  writeFileSync(join(pack, "modules", "incident", "README.md"), SHEET);
  const packs = new DirectoryPackSource([root]);
  return { ...FAKE_CONTEXT, root, packs, sheets: new MarkdownSheetReader() };
}

describe("accelerator describe (ADR-0073)", () => {
  it("gives a module's sheet as written and as blocks, and prints it as written", async () => {
    const { output, exitCode } = await executeUseCase(
      acceleratorDescribe,
      { pack: "itsm", module: "incident" },
      context(),
    );
    expect(exitCode).toBe(0);
    expect(output).toMatchObject({
      pack: "itsm",
      version: "0.3.0",
      module: "incident",
      label: "ITSM: incident",
      summary: "A new incident reaches the right team.",
      markdown: SHEET,
    });
    const blocks = (output as { blocks: { kind: string }[] }).blocks;
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "paragraph", "heading", "item"]);
    expect(acceleratorDescribe.render(output as never, "text")).toBe(SHEET.trimEnd());
  });

  it("gives the flow a sheet draws as a diagram, and another diagram as its text (ADR-0074)", async () => {
    const world = context();
    const flow = "flowchart LR\n  I[incident insert] -->|caller is a VIP| U{urgency above 1?}";
    const other = "sequenceDiagram\n  Agent->>Incident: Resolve";
    const sheet = `# bare\n\n## 2. Data flow\n\n\`\`\`mermaid\n${flow}\n\`\`\`\n\n\`\`\`mermaid\n${other}\n\`\`\`\n`;
    writeFileSync(join(world.root, "itsm", "modules", "bare", "README.md"), sheet);
    const { output } = await executeUseCase(
      acceleratorDescribe,
      { pack: "itsm", module: "bare" },
      world,
    );
    expect((output as { blocks: unknown[] }).blocks.slice(2)).toEqual([
      {
        kind: "diagram",
        direction: "right",
        steps: [
          { id: "I", text: "incident insert", shape: "box" },
          { id: "U", text: "urgency above 1?", shape: "question" },
        ],
        lines: [{ from: "I", to: "U", text: "caller is a VIP", dotted: false }],
        text: flow,
      },
      { kind: "code", language: "mermaid", text: other },
    ]);
    // The terminal prints the sheet as its authors wrote it.
    expect(acceleratorDescribe.render(output as never, "text")).toBe(sheet.trimEnd());
  });

  it("gives a sheet's sections, each with the part of the module it is about (ADR-0075)", async () => {
    const { output } = await executeUseCase(
      acceleratorDescribe,
      { pack: "itsm", module: "incident" },
      context(),
    );
    expect((output as { sections: unknown[] }).sections).toEqual([
      { title: "1. Purpose", part: "purpose", from: 2, to: 4 },
    ]);
  });

  it("says where the sheet would be for a module or a pack that has none", async () => {
    const world = context();
    const bare = await executeUseCase(acceleratorDescribe, { pack: "itsm", module: "bare" }, world);
    expect(bare.output).toMatchObject({ summary: null, markdown: "", blocks: [] });
    expect(acceleratorDescribe.render(bare.output as never, "text")).toBe(
      "ITSM: bare: nothing says what it provides yet (no modules/bare/README.md in the pack)",
    );
    const pack = await executeUseCase(acceleratorDescribe, { pack: "itsm" }, world);
    expect(acceleratorDescribe.render(pack.output as never, "text")).toBe(
      "itsm: nothing says what it provides yet (no README.md in the pack)",
    );
  });

  it("refuses a module the pack does not have", async () => {
    const asked = executeUseCase(acceleratorDescribe, { pack: "itsm", module: "nope" }, context());
    await expect(asked).rejects.toMatchObject({ code: "module-not-found" });
  });
});
