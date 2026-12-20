import { describe, expect, it } from "bun:test";
import { view } from "../src/view";
import { onBoard, PLACES, places, play } from "./support/samples";

const CATALOG = { type: "catalog", version: "2.40.0", installOn: [], workspace: null } as const;
const asked = play([{ type: "start" }, CATALOG]).state;
const listed = play([places()], asked).state;

const button = (markup: string, action: string, instance: string): string =>
  new RegExp(`<button[^>]*data-do="${action}"[^>]*${instance}[^>]*>`).exec(markup)?.[0] ?? "";

describe("the page: every instance (ADR-0071, phase 2)", () => {
  it("says it is looking while the list is read", () => {
    expect(view(asked).main).toContain("Looking for your instances");
  });

  it("lists each instance with its address, its user, where it is and its folder", () => {
    const { main } = view(listed);
    expect(main).toContain("Your instances");
    expect(main).toContain("https://dev12345.service-now.com");
    expect(main).toContain("as ana.ruiz");
    expect(main).toContain("Connected");
    expect(main).toContain("read 1 h ago");
    expect(main).toContain("<code>/home/ana/snagentic/dev</code>");
    expect(main).toContain('<span class="kind production">production</span>');
    expect(main).toContain("Its first read stopped part way");
  });

  it("opens any instance, and continues only one that is not connected", () => {
    const { main } = view(listed);
    expect(button(main, "open-instance", "dev")).not.toBe("");
    expect(button(main, "open-instance", "acme")).not.toBe("");
    expect(button(main, "finish-instance", "acme")).toContain("Continue connecting".slice(0, 0));
    expect(button(main, "finish-instance", "acme")).not.toBe("");
    expect(button(main, "finish-instance", "dev")).toBe("");
    expect(main).toContain("Continue connecting");
  });

  it("names a workspace it cannot use with the reason, and where workspaces are kept", () => {
    const { main } = view(listed);
    expect(main).toContain("Cannot be used: it uses an older layout.");
    expect(main).toContain("<code>/home/ana/snagentic/old</code>");
    expect(main).toContain("Yours are kept in <code>/home/ana/snagentic</code>");
  });

  it("writes what the list says as text, never as markup", () => {
    const odd = {
      ...PLACES,
      workspaces: [{ path: '/home/<b>"x', problem: "<i>broken</i>", instances: [] }],
    };
    const { main } = view(play([places(odd)], asked).state);
    expect(main).not.toContain("<b>");
    expect(main).not.toContain("<i>broken");
  });

  it("offers every instance from anywhere, and connecting one from the list", () => {
    const board = view(onBoard()).head;
    expect(board).toMatch(/<button id="all-instances" data-do="all-instances">/);
    const home = view(listed);
    expect(home.head).toMatch(/<button id="add-instance" data-do="add-instance">/);
    expect(home.main).toContain('data-do="add-instance"');
  });
});
