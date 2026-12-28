import { describe, expect, it } from "bun:test";
import type { Settings } from "../src/api";
import { INITIAL, type State } from "../src/state";
import { view } from "../src/view";
import { BOARD, onBoard, play, WORKSPACE } from "./support/samples";

const URL = onBoard().instances?.[0]?.url ?? "";
const SETTINGS: Settings = {
  file: "/home/ana/.config/snagentic/settings.json",
  workspaces: { folder: "/home/ana/snagentic", from: "default", saved: null },
  accelerators: { saved: null, packs: [] },
  data: null,
  licences: [],
  done: [],
};
const KEPT: Settings = {
  ...SETTINGS,
  accelerators: { saved: "/packs", packs: ["itsm"] },
  data: "/data/clients",
  licences: [
    { url: URL, pack: "itsm", licences: ["itsm-pro"] },
    { url: "https://other.service-now.com", pack: "itsm", licences: [] },
  ],
};
const said = (asked: "settings" | "saveSettings" | "keepLicences", output: Settings) =>
  ({
    type: "event",
    asked,
    event: { type: "result", output: { ...output }, text: "", exitCode: 0 },
  }) as const;
const needs = { ...BOARD, selected: ["incident"] };
const asks = (kinds: readonly ("licences" | "data-source")[]) =>
  ({
    type: "event",
    asked: "choice",
    event: {
      type: "result",
      output: {
        ...needs,
        needs: kinds.map((kind) =>
          kind === "licences" ? { kind, licences: BOARD.licences } : { kind },
        ),
      },
      text: "",
      exitCode: 0,
    },
  }) as const;
const withKept = (settings: Settings = KEPT): State => ({ ...onBoard(), settings });
const answersOf = (state: State) => (state.panel?.kind === "form" ? state.panel.answers : null);

describe("the saved settings (ADR-0076)", () => {
  it("are read once, when the page first knows where it works", () => {
    const catalog = {
      type: "catalog",
      version: "2",
      installOn: ["pdi"],
      workspace: WORKSPACE,
    } as const;
    const first = play([catalog], INITIAL);
    expect(first.effects.filter((e) => e.kind === "run" && e.asked === "settings")).toHaveLength(1);
    const again = play([catalog], first.state);
    expect(again.effects.some((e) => e.kind === "run" && e.asked === "settings")).toBe(false);
  });

  it("fill in an install's answers, and choose no data source", () => {
    const { state } = play(
      [{ type: "install", module: "incident" }, asks(["licences", "data-source"])],
      withKept(),
    );
    expect(answersOf(state)).toMatchObject({
      licences: ["itsm-pro"],
      folder: "/data/clients",
      data: null,
      notClient: false,
    });
  });

  it("keep the licences an install is told, only when they are new", () => {
    const plan = (settings: Settings, on: boolean) =>
      play(
        [
          { type: "install", module: "incident" },
          asks(["licences"]),
          on
            ? { type: "licence", licence: "itsm-pro", on }
            : { type: "answer", answers: { noLicences: true } },
          { type: "pick-done" },
        ],
        withKept(settings),
      ).effects.filter((e) => e.kind === "run" && e.asked === "keepLicences");
    expect(plan(KEPT, true)).toEqual([]);
    expect(plan(SETTINGS, true)).toMatchObject([
      {
        useCase: "settings save",
        input: { instance: "pdi", pack: "itsm", licences: ["itsm-pro"] },
      },
    ]);
    // None is an answer too.
    expect(plan(SETTINGS, false)).toMatchObject([{ input: { licences: [] } }]);
  });

  it("do not disturb an install when they are kept in passing", () => {
    const open = play([{ type: "install", module: "incident" }, asks(["licences"])], withKept());
    const after = play([said("keepLicences", KEPT)], open.state).state;
    expect(after.panel).toEqual(open.state.panel);
    expect(after.working).toEqual(open.state.working);
  });
});

describe("the Settings page (ADR-0076)", () => {
  const opened = (settings: Settings = KEPT) =>
    play([{ type: "open-settings" }, said("settings", settings)], withKept(settings)).state;

  it("opens from anywhere, with a workspace or without one", () => {
    expect(view(onBoard()).nav).toContain('data-do="open-settings"');
    const none = play([{ type: "open-settings" }], { ...INITIAL, version: "2" });
    expect(view(none.state).main).toContain("Reading your settings");
    const read = play([said("settings", SETTINGS)], none.state).state;
    expect(view(read).main).toContain("Folders on this computer");
    expect(view(read).main).not.toContain("licences on");
  });

  it("shows what is kept, where, and that passwords are not in it", () => {
    const { main } = view(opened());
    expect(main).toContain('value="/packs"');
    expect(main).toContain("Found in it: itsm.");
    expect(main).toMatch(/id="settings-licence-itsm-pro"[^>]* checked/);
    expect(main).toContain("other.service-now.com, itsm: none");
    expect(main).toContain(KEPT.file);
    expect(main).toContain("Passwords are never in it");
  });

  it("saves the folders with the licences of the instance in use, and says so", () => {
    const saving = play(
      [
        { type: "settings-answer", answers: { data: "/data/new" } },
        { type: "settings-licence", licence: "itsm-pro", on: false },
        { type: "save-settings" },
      ],
      opened(),
    );
    expect(saving.effects.at(-1)).toMatchObject({
      useCase: "settings save",
      input: {
        workspaces: "",
        accelerators: "/packs",
        data: "/data/new",
        instance: "pdi",
        pack: "itsm",
        licences: [],
      },
    });
    const saved = play([said("saveSettings", { ...KEPT, data: "/data/new" })], saving.state);
    expect(view(saved.state).main).toContain(">Saved</span>");
    // Its accelerators may now be others.
    expect(saved.effects.some((e) => e.kind === "run" && e.asked === "packs")).toBe(true);
    const changed = play([{ type: "settings-answer", answers: { data: "" } }], saved.state).state;
    expect(view(changed).main).not.toContain(">Saved</span>");
  });

  it("keeps what was typed when a folder is refused", () => {
    const typed = play(
      [{ type: "settings-answer", answers: { accelerators: "/wrong" } }, { type: "save-settings" }],
      opened(),
    ).state;
    const error = {
      type: "error",
      code: "settings-folder",
      message: "/wrong holds no accelerator",
      hint: "h",
      exitCode: 2,
    } as const;
    const { main } = view(
      play([{ type: "event", asked: "saveSettings", event: error }], typed).state,
    );
    expect(main).toContain("/wrong holds no accelerator");
    expect(main).toContain('value="/wrong"');
  });

  it("says when the computer's own variable names the folder", () => {
    const from = { folder: "/else", from: "environment", saved: null } as const;
    expect(view(opened({ ...KEPT, workspaces: from })).main).toContain("SNAGENTIC_WORKSPACES_DIR");
  });

  it("is where a workspace with no accelerator is sent", () => {
    const { main } = view({ ...onBoard(), board: null, packs: [], pack: null });
    expect(main).toContain('data-do="open-settings"');
    expect(main).not.toContain("snagentic.yaml");
  });
});
