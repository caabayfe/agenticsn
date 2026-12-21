import { describe, expect, it } from "bun:test";
import { changed, clicked } from "../src/dom-actions";
import type { State } from "../src/state";
import { inputOf, missing, offersIn, startOf } from "../src/tasks";
import { view } from "../src/view";
import { onBoard, play, result, WORKSPACE } from "./support/samples";

const text = (more = {}) => ({ type: "string", ...more });
const USE_CASES = [
  {
    name: "update-sets list",
    summary: "List open update sets",
    section: "Manage",
    details: "Lists them.",
    effects: "Reads the instance.",
    arguments: ["instance"],
    flags: { readOnly: true },
    input: {
      required: ["instance"],
      properties: { days: { type: "integer", default: 30 }, instance: text() },
    },
  },
  {
    name: "update-sets show",
    summary: "Show an update set",
    section: "Manage",
    flags: { readOnly: true },
    input: { required: ["instance", "id"], properties: { instance: text(), id: text() } },
  },
  {
    name: "find",
    summary: "Find records",
    section: "Understand",
    arguments: ["text"],
    flags: { readOnly: true },
    input: {
      properties: { text: text({ default: "" }), code: { type: "boolean", default: false } },
    },
  },
  {
    name: "apps install",
    summary: "Install a store application",
    section: "Additional workflows",
    effects: "Installs <it>.",
    arguments: ["instance", "scope"],
    flags: { readOnly: false },
    input: {
      required: ["instance", "scope"],
      properties: {
        instance: text({ enum: ["pdi"] }),
        scope: text({ description: "its <scope>" }),
        demoData: { type: "boolean", default: false },
        only: { type: "array", items: text() },
        confirm: { type: "boolean", default: false },
      },
    },
  },
  { name: "accelerator install", summary: "Install", section: "Additional workflows", flags: {} },
  { name: "odd", summary: "Says nothing of itself" },
  { nameless: true },
];
const OFFERS = offersIn(USE_CASES);
const offer = (name: string) => {
  const one = OFFERS.find((o) => o.name === name);
  if (one === undefined) throw new Error(name);
  return one;
};
const on = (): State => ({ ...onBoard(), offers: OFFERS });
const open = (name: string, values = {}, run = false) =>
  play([{ type: "task", name, values, run }], on());
const done = (output: Record<string, unknown>, as = "as text") =>
  ({ type: "event", asked: "task", event: result(output, as) }) as const;

describe("a command as a form (ADR-0071, phase 3)", () => {
  it("makes its fields from its options, the ones it needs first, and never `confirm`", () => {
    expect(offer("apps install").fields.map((f) => [f.name, f.kind, f.required])).toEqual([
      ["instance", "choice", true],
      ["scope", "text", true],
      ["demoData", "tick", false],
      ["only", "list", false],
    ]);
    expect(offer("apps install").confirms).toBe(true);
    expect(offer("update-sets list").fields.map((f) => f.initial)).toEqual(["", "30"]);
  });

  it("takes a command that does not say it only reads as one that changes something", () => {
    expect(offer("odd").readOnly).toBe(false);
    expect(OFFERS).toHaveLength(USE_CASES.length - 1);
  });

  it("starts from the instance and the accelerator in use", () => {
    const using = { instance: "pdi", pack: "itsm" };
    expect(startOf(offer("update-sets list"), using)).toEqual({ instance: "pdi", days: "30" });
    expect(startOf(offer("find"), using, { text: "sla", other: "x" })).toEqual({
      text: "sla",
      code: false,
    });
  });

  it("sends only what was given, each as its option takes it", () => {
    const apps = offer("apps install");
    const values = { instance: "pdi", scope: " sn_x ", demoData: false, only: "a\n\n b, c \n" };
    expect(inputOf(apps, values, false)).toEqual({
      instance: "pdi",
      scope: "sn_x",
      only: ["a", "b, c"],
    });
    expect(inputOf(apps, { ...values, demoData: true }, true)).toMatchObject({
      demoData: true,
      confirm: true,
    });
    expect(inputOf(offer("update-sets list"), { instance: "pdi", days: "7" }, true)).toEqual({
      instance: "pdi",
      days: 7,
    });
    expect(missing(apps, { instance: "pdi", scope: "  " })).toEqual(["scope"]);
  });
});

describe("running a command from the page", () => {
  it("runs one that only reads as it opens, when it lacks nothing", () => {
    expect(open("update-sets list", {}, true).last).toEqual({
      kind: "run",
      asked: "task",
      useCase: "update-sets list",
      input: { instance: "pdi", days: 30 },
      workspace: WORKSPACE,
    });
    expect(open("update-sets show", {}, true).effects).toEqual([]);
    expect(open("update-sets list").effects).toEqual([]);
  });

  it("never runs one that changes something without a yes, whatever opened it", () => {
    const values = { scope: "sn_x" };
    const opened = open("apps install", values, true);
    expect(opened.effects).toEqual([]);
    const asked = play([{ type: "task-run" }], opened.state);
    expect(asked.effects).toEqual([]);
    expect(view(asked.state).main).toContain("Installs &lt;it&gt;.");
    expect(view(asked.state).main).toContain("Run this on pdi?");
    expect(play([{ type: "task-confirm" }], asked.state).last).toMatchObject({
      useCase: "apps install",
      input: { instance: "pdi", scope: "sn_x", confirm: true },
    });
    // An answer changed after the question asks it again.
    const edited = play(
      [{ type: "task-answer", field: "scope", value: "sn_y" }, { type: "task-confirm" }],
      asked.state,
    );
    expect(edited.effects).toEqual([]);
  });

  it("asks whose instance it is before anything brings demo data", () => {
    const asked = play(
      [{ type: "task-run" }],
      open("apps install", { scope: "sn_x", demoData: true }).state,
    ).state;
    expect(view(asked).main).toContain("pdi is not a client's instance");
    expect(play([{ type: "task-confirm" }], asked).effects).toEqual([]);
    const said = play([{ type: "task-not-client", on: true }, { type: "task-confirm" }], asked);
    expect(said.last).toMatchObject({ input: { demoData: true, confirm: true } });
  });

  it("keeps to their own screens the commands that have one", () => {
    expect(open("accelerator install", {}, true).state.screen.kind).toBe("board");
    const { main } = view(play([{ type: "tasks" }], on()).state);
    expect(main).toMatch(/data-do="board"[^>]*>Install modules</);
    expect(main).not.toContain("{&quot;name&quot;:&quot;accelerator install&quot;");
  });

  it("reads the workspace again after a change, and not after a read", () => {
    const confirm = [{ type: "task-run" }, { type: "task-confirm" }] as const;
    const changing = play(confirm, open("apps install", { scope: "sn_x" }).state).state;
    expect(play([done({})], changing).effects.map((e) => e.kind)).toEqual([
      "catalog",
      "run",
      "run",
    ]);
    expect(play([done({ records: [] })], open("find", {}, true).state).effects).toEqual([]);
  });
});

describe("what a command gave", () => {
  const SET = {
    sysId: "abc",
    name: "Fix <b>",
    state: "in progress",
    application: "Global",
    owner: "ana",
    updates: 3,
    isDefault: false,
    updatedOn: "2026-12-20",
  };

  it("lists update sets with a way to open and export each", () => {
    const listed = { instance: "pdi", updateSets: [SET] };
    const { state } = play([done(listed)], open("update-sets list", {}, true).state);
    const { main, nav, head } = view(state);
    expect(head).toContain("<b>Update sets</b>");
    expect(main).toContain("Fix &lt;b&gt;");
    expect(main).toContain(
      "update-sets export&quot;,&quot;values&quot;:{&quot;instance&quot;:&quot;pdi&quot;,&quot;id&quot;:&quot;abc&quot;",
    );
    expect(nav).toMatch(/data-do="task"[^>]*aria-current="page"[^>]*>.*Update sets/);
  });

  // What the page shows of a command's output.
  const shown = (name: string, output: Record<string, unknown>) =>
    view({
      ...on(),
      screen: {
        kind: "task",
        name,
        values: {},
        confirming: false,
        notClient: false,
        result: { output, text: "" },
      },
      offers: offersIn([{ name, flags: { readOnly: true } }]),
    }).main;

  it("says so when there is nothing to list", () => {
    expect(shown("update-sets list", { instance: "pdi", updateSets: [] })).toContain(
      "No update set is open",
    );
    expect(shown("update-sets show", { instance: "pdi", updateSet: SET, updates: [] })).toContain(
      "It holds no update.",
    );
    expect(shown("find", { records: [] })).toContain("Nothing found.");
    expect(shown("plugins list", { asOf: null, storeApps: [], plugins: [] })).toContain(
      "None matches.",
    );
  });

  it("shows what an update set holds, and what its export left out", () => {
    const update = { name: "sys_script_1", targetName: "Set <x>", type: "Business Rule" };
    const held = { ...update, action: "DELETE", updatedBy: "ana", updatedOn: "2026-12-20" };
    const set = shown("update-sets show", { instance: "pdi", updateSet: SET, updates: [held] });
    expect(set).toContain("Set &lt;x&gt;");
    expect(set).toContain("DELETE");
    const file = { name: "Fix", updates: 1, path: "/w/fix.xml" };
    expect(shown("update-sets export", { ...file, withheld: [] })).not.toContain("secret");
    const withheld = [{ target: "a <key>", reason: "holds a password" }];
    const kept = shown("update-sets export", { ...file, withheld });
    expect(kept).toContain("/w/fix.xml");
    expect(kept).toContain("a &lt;key&gt;: holds a password");
  });

  it("lists store applications and plugins, and stops a long list with a word on the rest", () => {
    const app = { scope: "sn_x", name: "App", version: "1.2", active: false };
    const plugin = { id: "com.x", name: "Plug", version: "3", active: true };
    const some = { asOf: "2026-12-20 10:00", storeApps: [app], plugins: [plugin] };
    const list = shown("plugins list", some);
    expect(list).toContain("on 2026-12-20 10:00 UTC");
    expect(list).toMatch(/sn_x.*Store application.*1\.2.*Inactive.*com\.x.*Plugin.*Active/s);
    const many = shown("plugins list", { ...some, plugins: Array(300).fill(plugin) });
    expect(many).toContain("The first 200 of 301.");
  });

  it("shows what a search found, with the lines that match and a way to explain each", () => {
    const record = {
      path: "global/a.yaml",
      name: "SLA <a>",
      className: "sys_script",
      scope: "global",
      active: false,
      matches: [{ line: 4, text: "if (a < b)" }],
    };
    const one = { instance: "pdi", total: 9, more: true, records: [record] };
    const markup = shown("find", one);
    expect(markup).toContain("9 found, the first 1 shown.");
    expect(markup).toContain("4: if (a &lt; b)");
    expect(markup).toContain("inactive");
    expect(markup).toContain(
      "describe&quot;,&quot;values&quot;:{&quot;target&quot;:&quot;global/a.yaml&quot;",
    );
    const all = { ...one, more: false, records: [{ ...record, active: true, matches: undefined }] };
    expect(shown("find", all)).not.toContain("shown.");
  });

  it("says of each health check how it went and what to do", () => {
    const checks = [
      { name: "git", status: "ok", detail: "2.54", hint: null },
      { name: "agent", status: "warn", detail: "not installed", hint: "run it" },
      { name: "keychain", status: "fail", detail: "refused", hint: null },
      { name: "network", status: "unavailable", detail: "not asked", hint: null },
    ];
    const bad = shown("doctor", { ok: false, checks });
    for (const word of ["Good", "Look at this", "run it", "Failed", "unavailable"]) {
      expect(bad).toContain(word);
    }
    expect(bad).toContain("Something needed does not work");
    expect(shown("doctor", { ok: true, checks: [] })).toContain("Everything needed works.");
  });

  it("shows any other as the terminal prints it, as text", () => {
    const run = play([{ type: "task-run" }, { type: "task-confirm" }], open("odd").state).state;
    expect(view(play([done({}, "<i>raw</i>")], run).state).main).toContain(
      "&lt;i&gt;raw&lt;/i&gt;",
    );
  });

  it("keeps the answers when it fails", () => {
    const failed = {
      type: "error",
      code: "x",
      message: "It failed",
      hint: "h",
      exitCode: 1,
    } as const;
    const { state } = play(
      [{ type: "event", asked: "task", event: failed }],
      open("find", { text: "sla" }, true).state,
    );
    expect(view(state).main).toContain("It failed");
    expect(view(state).main).toContain('value="sla"');
  });

  it("names in the navigator only what the console offers", () => {
    expect(view(on()).nav).toContain("Search");
    expect(view(on()).nav).not.toContain("Health check");
    expect(view(onBoard()).nav).not.toContain("All tasks");
  });
});

describe("a command's controls", () => {
  it("read a field by its option, and a button by what it opens", () => {
    const field = { name: "task:scope", value: "sn_x", checked: false };
    expect(changed(field)).toEqual({ type: "task-answer", field: "scope", value: "sn_x" });
    expect(changed({ name: "task-tick:full", value: "on", checked: true })).toEqual({
      type: "task-answer",
      field: "full",
      value: true,
    });
    expect(changed({ name: "task", value: "", checked: false })).toBeNull();
    const opens = JSON.stringify({ name: "find", values: { text: "a", n: 4 }, run: true });
    expect(clicked("task", opens)).toEqual({
      type: "task",
      name: "find",
      values: { text: "a" },
      run: true,
    });
    for (const bad of ["", "{", "null", '{"values":{}}']) expect(clicked("task", bad)).toBeNull();
  });
});
