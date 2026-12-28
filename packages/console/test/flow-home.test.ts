import { describe, expect, it } from "bun:test";
import { view } from "../src/view";
import { NO_PLACES, onBoard, PLACES, places, play, result, WORKSPACE } from "./support/samples";

const CATALOG = { type: "catalog", version: "2.40.0", installOn: [] } as const;
const DEV = "/home/ana/snagentic/dev";
const ACME = "/home/ana/snagentic/acme";

// A console started outside any workspace, by a person who has some.
const listed = () => play([{ type: "start" }, { ...CATALOG, workspace: null }, places()]).state;

describe("the page's flow (ADR-0071, phase 2): every instance", () => {
  it("started outside a workspace, lists the person's instances", () => {
    const { state, effects } = play([{ type: "start" }, { ...CATALOG, workspace: null }]);
    expect(effects).toEqual([
      { kind: "catalog" },
      { kind: "run", asked: "places", useCase: "workspaces", input: {} },
      { kind: "run", asked: "settings", useCase: "settings show", input: {} },
    ]);
    expect(state).toMatchObject({ screen: { kind: "home" }, places: null, working: null });
    expect(listed()).toMatchObject({ screen: { kind: "home" }, places: PLACES, workspace: null });
  });

  it("moves to the workspace of the instance that is chosen, and reads it", () => {
    const chosen = play([{ type: "open-instance", workspace: DEV, instance: "dev" }], listed());
    expect(chosen.state).toMatchObject({
      workspace: DEV,
      instance: "dev",
      instances: null,
      packs: null,
      screen: { kind: "board" },
    });
    expect(chosen.effects).toEqual([
      { kind: "catalog", workspace: DEV },
      { kind: "run", asked: "instances", useCase: "instance list", input: {}, workspace: DEV },
      { kind: "run", asked: "packs", useCase: "accelerator list", input: {}, workspace: DEV },
    ]);
  });

  it("opens a workspace that has no instance yet", () => {
    const opened = play([{ type: "open-instance", workspace: DEV, instance: null }], listed());
    expect(opened.state).toMatchObject({
      workspace: DEV,
      instance: null,
      screen: { kind: "board" },
    });
  });

  it("goes on connecting an instance with the answers its profile holds, in its workspace", () => {
    const form = play([{ type: "finish-instance", workspace: ACME, instance: "acme" }], listed());
    expect(form.state).toMatchObject({
      workspace: ACME,
      screen: {
        kind: "connect",
        form: {
          url: "https://acme.service-now.com",
          name: "acme",
          kind: "production",
          username: "ana.reader",
          clientId: "console",
          path: "",
          // Acknowledged again by the person, never by the page.
          readOnly: false,
        },
      },
    });
    const answered = play(
      [{ type: "connect-answer", answers: { readOnly: true } }, { type: "connect" }],
      form.state,
    );
    expect(answered.last).toMatchObject({
      kind: "run",
      useCase: "onboard",
      workspace: ACME,
      input: { name: "acme", url: "https://acme.service-now.com", kind: "production" },
    });
  });

  it("does nothing for an instance the list does not hold", () => {
    const state = listed();
    const asked = { type: "finish-instance", workspace: ACME, instance: "gone" } as const;
    expect(play([asked], state)).toMatchObject({ state, effects: [] });
  });

  it("goes back to every instance from a workspace, and leaves that workspace", () => {
    const back = play([{ type: "all-instances" }], onBoard());
    expect(back.state).toMatchObject({
      workspace: null,
      instance: null,
      pack: null,
      board: null,
      screen: { kind: "home" },
    });
    // The console says again which workspace it was started in, if any.
    expect(back.effects).toEqual([
      { kind: "catalog" },
      { kind: "run", asked: "places", useCase: "workspaces", input: {} },
    ]);
    const own = play([{ ...CATALOG, workspace: WORKSPACE }, places()], back.state);
    expect(own.state).toMatchObject({ workspace: WORKSPACE, screen: { kind: "home" } });
    // What that workspace holds is read again: Modules, pressed next, knows its instance.
    expect(own.effects.map((e) => e.kind === "run" && e.asked)).toEqual(["instances", "packs"]);
    expect(own.state.instances).toBeNull();
    const { instances } = onBoard();
    const list = result({ instances });
    const read = play([{ type: "event", asked: "instances", event: list }], own.state).state;
    expect(read.screen.kind).toBe("home");
    const modules = play([{ type: "board" }], read).state;
    expect(modules.instances).toEqual(instances);
    expect(view(modules).main).not.toContain("has no instance yet");
  });

  it("connects another instance from the list", () => {
    const form = play([{ type: "add-instance" }], listed());
    expect(form.state.screen).toMatchObject({ kind: "connect" });
  });

  it("keeps the list when it is read again and nothing is there any more", () => {
    const emptied = play([places(NO_PLACES)], listed());
    expect(emptied.state.screen).toMatchObject({ kind: "connect" });
  });
});
