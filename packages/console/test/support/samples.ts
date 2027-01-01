import type { Module, Places, Plan, RunEvent, Status } from "../../src/api";
import { type Action, step } from "../../src/flow";
import { type Effect, INITIAL, type State } from "../../src/state";

export function module(id: string, overrides: Partial<Module> = {}): Module {
  return {
    id,
    label: `ITSM: ${id}`,
    dependsOn: [],
    installed: false,
    report: null,
    state: "ready",
    installable: true,
    components: [],
    waitsOn: [],
    process: null,
    licences: [],
    licenceGroup: null,
    demo: false,
    summary: null,
    ...overrides,
  };
}

// The workspace the console was started in.
export const WORKSPACE = "/work/acme";

export const REPORT = "accelerators/installs/pdi/itsm-abc123/report.md";

export const BOARD: Status = {
  pack: "itsm",
  version: "0.25.0",
  summary: "A service-centred ITSM implementation.",
  instance: "pdi",
  kind: "development",
  username: "admin",
  processes: [
    { id: "shared", label: "Shared foundations" },
    { id: "incident", label: "Incident management" },
  ],
  licences: [{ id: "itsm-pro", label: "ITSM Professional" }],
  pulled: true,
  modules: [
    module("foundation", { installed: true, report: REPORT, process: "shared" }),
    module("incident", { dependsOn: ["foundation"], process: "incident" }),
    module("on-call", {
      process: "incident",
      state: "needs-components",
      components: [
        {
          kind: "plugin",
          id: "com.snc.on_call_rotation",
          state: "inactive",
          version: "1.0.0",
          minVersion: null,
          entitlement: "free",
        },
      ],
    }),
    module("predictive", {
      state: "blocked",
      installable: false,
      waitsOn: ["incident"],
      licences: ["itsm-pro"],
      licenceGroup: "itsm-pro",
    }),
  ],
  selected: [],
  unknown: [],
  waiting: [],
  choice: null,
  needs: [],
  unfinished: null,
};

export const NEEDS: Status = {
  ...BOARD,
  selected: ["foundation", "incident"],
  needs: [
    { kind: "licences", licences: [{ id: "itsm-pro", label: "ITSM Professional" }] },
    { kind: "data-source", demo: { modules: [], applications: [] } },
    { kind: "domain", domains: ["TOP", "TOP/Acme"] },
  ],
};

// The board with a demo module in the incident family.
export const DEMO_BOARD: Status = {
  ...BOARD,
  modules: [
    ...BOARD.modules,
    module("tour", { demo: true, process: "incident", dependsOn: ["incident"] }),
  ],
};

// What status says of a selection that holds it, and a store application with demo data.
export const DEMO_NEEDS: Status = {
  ...DEMO_BOARD,
  selected: ["foundation", "incident", "tour"],
  needs: [{ kind: "data-source", demo: { modules: ["tour"], applications: ["sn_dex"] } }],
};

export const PLAN: Plan = {
  planId: "6c3f87f40b359577",
  planPath: ".snagentic/pdi/install-plan.md",
  reportPath: null,
  problems: [],
  outside: [],
  setAside: [],
  warnings: [],
  modules: ["incident"],
  steps: [],
  stopped: null,
  commit: null,
  pack: "itsm",
  version: "0.25.0",
  instance: "pdi",
  page: {
    title: "Incident, itsm 0.25.0 on pdi (development)",
    lines: [
      { part: "add", title: "We add", text: "12 records of ours: 12 that do the work" },
      { part: "change", title: "We change", text: "nothing of ServiceNow's" },
      {
        part: "delete",
        title: "We delete",
        text: "1 of ours, which version 0.25.0 no longer has",
        items: ['the rule "Copy the <location>"'],
      },
      { part: "no-undo", title: "Can't be undone:", text: "the 2 ServiceNow apps we switch on" },
      {
        part: "afterwards",
        title: "You do afterwards:",
        text: "1 thing",
        steps: [{ text: "name your mail gateway", module: "incident" }],
      },
    ],
  },
  activates: [{ id: "com.snc.incident.mim", modules: ["incident"] }],
  installs: [{ id: "sn_dex", version: "5.3.2", demoData: true, modules: ["incident"] }],
  updates: [{ scope: "sn_ex_sp", name: "Portal", from: "44.2.3", to: "45.0.1", major: true }],
  demoOnly: ["incident-demo"],
  dataSource: "directory",
  rows: 120,
  existing: [],
  pace: "gentle",
  time: { gentle: { low: 7200, high: 16200 }, steady: { low: 3600, high: 12600 } },
  stop: null,
  skipped: [{ id: "predictive", reason: "needs the licence ITSM Professional" }],
  missingFields: [
    {
      field: "incident.problem_id",
      from: "com.snc.problem",
      blocking: false,
      modules: [{ module: "incident", effect: "the related problem is not shown" }],
    },
  ],
  notes: ["2 update sets of this pack are still in progress"],
  setup: [{ job: "ITSM: train the model", note: "Trains it once.", modules: ["incident"] }],
  settings: [
    {
      property: "glide.ui.incident.x",
      module: "incident",
      names: "the incident form's default",
      from: "the pack",
      onInstance: "sets it where it is empty",
    },
  ],
};

export const RAN: Plan = {
  ...PLAN,
  reportPath: REPORT,
  commit: "0123456789abcdef",
  steps: [
    { step: "activate com.snc.incident.mim", outcome: "done", detail: "active", seconds: 41.6 },
    { step: "module incident", outcome: "done", detail: "12 units delivered", seconds: 95 },
  ],
};

export const STOPPED: Plan = {
  ...RAN,
  steps: [{ step: "module incident", outcome: "stopped", detail: "the gate blocks 1", seconds: 3 }],
  stopped: { step: "module incident", outcome: "stopped", detail: "the gate blocks 1", seconds: 3 },
  stop: {
    kind: "other",
    says: "This step did not finish.",
    next: "The reason is below. When it is solved, continue.",
    action: null,
  },
};

export const result = (output: Record<string, unknown>, text = "as text"): RunEvent => ({
  type: "result",
  output,
  text,
  exitCode: 0,
});

// A person's workspaces as `workspaces` lists them: one instance connected, one whose read
// stopped part way, and a workspace this snagentic cannot work in.
export const PLACES: Places = {
  folder: "/home/ana/snagentic",
  workspaces: [
    {
      path: "/home/ana/snagentic/dev",
      problem: null,
      instances: [
        {
          name: "dev",
          url: "https://dev12345.service-now.com",
          kind: "development",
          username: "ana.ruiz",
          clientId: null,
          phase: "integrated",
          ready: true,
          lastPull: "2026-12-20 09:00:00",
          minutesSinceLastPull: 90,
        },
      ],
    },
    {
      path: "/home/ana/snagentic/acme",
      problem: null,
      instances: [
        {
          name: "acme",
          url: "https://acme.service-now.com",
          kind: "production",
          username: "ana.reader",
          clientId: "console",
          phase: "interrupted",
          ready: false,
          lastPull: null,
          minutesSinceLastPull: null,
        },
      ],
    },
    { path: "/home/ana/snagentic/old", problem: "it uses an older layout", instances: [] },
  ],
};

export const NO_PLACES: Places = { folder: "/home/ana/snagentic", workspaces: [] };

// What the console says of a person's workspaces, as the page receives it.
export const places = (listed: Places = PLACES): Action => ({
  type: "event",
  asked: "places",
  event: result(listed),
});

// Plays actions one after the other, and keeps what each asked the console.
export function play(actions: readonly Action[], from: State = INITIAL) {
  let state = from;
  const effects: Effect[] = [];
  for (const action of actions) {
    const next = step(state, action);
    state = next.state;
    effects.push(...next.effects);
  }
  return { state, effects, last: effects.at(-1) };
}

// The page with the board of the only development instance and the only pack read.
export function onBoard(board: Status = BOARD, installOn: readonly string[] = ["pdi"]): State {
  return play([
    { type: "start" },
    { type: "catalog", version: "2.36.0", installOn, workspace: WORKSPACE },
    {
      type: "event",
      asked: "instances",
      event: result({
        instances: [
          {
            name: board.instance,
            url: "https://dev1.service-now.com",
            kind: board.kind,
            username: "admin",
            usernameSource: "instance.yaml",
          },
        ],
      }),
    },
    {
      type: "event",
      asked: "packs",
      event: result({
        packs: [{ id: "itsm", version: "0.25.0", summary: null, modules: [], processes: [] }],
        invalid: [],
      }),
    },
    { type: "event", asked: "board", event: result(board) },
  ]).state;
}

// The panel asking what the install of `incident` needs, with status' answer.
export function onNeeds(needs: Status = NEEDS): State {
  return play(
    [
      { type: "install", module: "incident" },
      { type: "event", asked: "choice", event: result(needs) },
    ],
    onBoard(),
  ).state;
}

// The panel showing the plan of that install, with the demo data.
export function onPlan(plan: Plan = PLAN, text = "Install plan <6c3f>"): State {
  return play(
    [
      {
        type: "answer",
        answers: { noLicences: true, data: "demo", notClient: true, domain: "TOP" },
      },
      { type: "pick-done" },
      { type: "event", asked: "plan", event: result(plan, text) },
    ],
    onNeeds(),
  ).state;
}
