import { describe, expect, it } from "bun:test";
import * as fc from "fast-check";
import {
  leavesSteps,
  sheetPath,
  summaryOf,
} from "../../src/accelerators/pack/domain/sheet-summary";

describe("a sheet's summary (ADR-0073)", () => {
  it("is the quote under the title, as one line", () => {
    const sheet = [
      "# incident-core",
      "",
      "> A new incident reaches the team that supports what it is about,",
      "> and a closed incident stays as it is.",
      "",
      "## 1. Purpose",
      "",
      "The base of the incident process.",
    ].join("\n");
    expect(summaryOf(sheet)).toBe(
      "A new incident reaches the team that supports what it is about, and a closed incident stays as it is.",
    );
  });

  it("is the first paragraph where the sheet opens with one", () => {
    const sheet =
      "# incident-task\n\nTasks inside an incident.\nTier: Foundation.\n\n## 1. Purpose\n";
    expect(summaryOf(sheet)).toBe("Tasks inside an incident. Tier: Foundation.");
    expect(summaryOf("Opens without a title.\n\nMore.")).toBe("Opens without a title.");
    expect(summaryOf("# title\r\n\r\n> Windows line ends.\r\n\r\n## 1. Purpose")).toBe(
      "Windows line ends.",
    );
  });

  it("is plain text: emphasis, code marks and link targets are dropped", () => {
    const sheet =
      "# m\n\n> **Now Assist** as *shipped*, where `promote_to_p1` is on: see [the guide](docs/guide.md) and ![a picture](p.png).";
    expect(summaryOf(sheet)).toBe(
      "Now Assist as shipped, where promote_to_p1 is on: see the guide and a picture.",
    );
  });

  it("is nothing where the sheet opens with a section, a list, a table, code or markup", () => {
    expect(
      summaryOf("# change-assessment\n\n## 1. Purpose\n\nRequire reviewed evidence."),
    ).toBeNull();
    expect(summaryOf("# m\n\n- one\n- two")).toBeNull();
    expect(summaryOf("# m\n\n1. one")).toBeNull();
    expect(summaryOf("# m\n\n| a | b |\n|---|---|")).toBeNull();
    expect(summaryOf("# m\n\n```sh\nsnagentic ui\n```")).toBeNull();
    expect(summaryOf("# m\n\n<div>raw</div>")).toBeNull();
    expect(summaryOf("# only a title")).toBeNull();
    expect(summaryOf("")).toBeNull();
    expect(summaryOf(undefined)).toBeNull();
  });

  it("ends at a section that follows with no blank line", () => {
    expect(summaryOf("# m\n\nWhat it gives.\n## 1. Purpose\nMore.")).toBe("What it gives.");
  });

  it("is the words of the opening, whatever they are, on one line", () => {
    const word = fc.stringMatching(/^[A-Za-z0-9,.:;()'-]{1,12}$/);
    const opening = fc.array(fc.array(word, { minLength: 1, maxLength: 8 }), {
      minLength: 1,
      maxLength: 4,
    });
    fc.assert(
      fc.property(opening, fc.boolean(), (lines, quoted) => {
        // A line that would read as a list or a heading is not an opening.
        fc.pre(lines.every((line) => /^[A-Za-z]/.test(line[0] ?? "")));
        const text = lines.map((line) => `${quoted ? "> " : ""}${line.join(" ")}`).join("\n");
        expect(summaryOf(`# title\n\n${text}\n\n## 1. Purpose\n`)).toBe(lines.flat().join(" "));
      }),
    );
  });

  it("names where a module's sheet and a pack's are", () => {
    expect(sheetPath("incident-core")).toBe("modules/incident-core/README.md");
    expect(sheetPath()).toBe("README.md");
  });
});

describe("what a sheet leaves to the client (ADR-0095)", () => {
  const sheet = (...section: string[]) =>
    [
      "# incident-core",
      "",
      "> Purpose.",
      "",
      ...section,
      "",
      "## 7. Troubleshooting",
      "",
      "x",
    ].join("\n");

  it("is something when its client steps say more than that there are none", () => {
    expect(leavesSteps(sheet("## 6. Client steps", "", "Name your mail gateway."))).toBe(true);
    expect(leavesSteps(sheet("## Client steps", "", "- one", "", "### More", "", "x"))).toBe(true);
  });

  it("is nothing without the section, with an empty one, or with one that says none", () => {
    expect(leavesSteps(undefined)).toBe(false);
    expect(leavesSteps(sheet())).toBe(false);
    expect(leavesSteps(sheet("## 6. Client steps"))).toBe(false);
    expect(leavesSteps(sheet("## 6. Client steps", "", "None."))).toBe(false);
  });
});
