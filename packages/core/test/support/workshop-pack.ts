import type { ClientFolders } from "@snagentic/core";
import { memoryPacks, packFiles } from "./memory-packs";

// A small accelerator with a workshop (ADR-0091): two sessions and every kind of question.

const column = (required = false) => ({ required });

export const MODULES = {
  base: {
    label: "Base",
    data: [
      {
        entity: "user",
        table: "u_user",
        key: ["user_name"],
        columns: { user_name: column(true), email: column(true) },
      },
      {
        entity: "group",
        table: "u_group",
        key: ["name"],
        anchors: true,
        columns: { name: column(true), manager: { required: true, references: "user" } },
      },
      {
        entity: "group_role",
        table: "u_role",
        key: ["group", "role"],
        columns: { group: column(true), role: column(true) },
      },
      {
        entity: "span",
        table: "u_span",
        key: ["schedule", "name"],
        defaults: true,
        columns: { schedule: column(true), name: column(true), type: {}, start: {}, end: {} },
      },
    ],
    settings: [{ property: "acc.fallback", own: true, note: "the safety net" }],
  },
  hold: {
    label: "Hold",
    dependsOn: ["base"],
    data: [
      {
        entity: "choice",
        table: "u_choice",
        key: ["element", "value"],
        columns: { element: column(true), value: column(true), label: column(true), sequence: {} },
      },
      {
        entity: "sla",
        table: "u_sla",
        key: ["sla"],
        columns: { sla: column(true), minutes: column(true), name: {} },
      },
    ],
    settings: [
      { property: "acc.days", own: true, note: "days on hold" },
      { property: "acc.vip", own: true, note: "the lowest VIP priority" },
      { property: "acc.zone", own: true, note: "the time zone" },
    ],
  },
  tour: {
    label: "Tour",
    demo: true,
    data: [{ entity: "story", table: "u_story", key: ["name"], columns: { name: column(true) } }],
  },
};

const provide = { kind: "provide" };
const ours = { kind: "default" };

export const WORKSHOP = {
  title: "Mini workshop",
  prepare: ["Walk each story"],
  agenda: [{ at: "0-10", what: "The process", how: "One page" }],
  differently: ["Keep the default"],
  promise: ["A date"],
  sessions: [
    {
      id: "kickoff",
      title: "Kick-off",
      minutes: 60,
      who: "Sponsor",
      always: true,
      questions: [
        {
          id: "K1",
          topic: "New",
          question: "Is the instance new?",
          kind: "confirm",
          why: "One in use needs an assessment",
        },
        { ...provide, id: "S1", topic: "People", question: "Who?", list: ["People", "Teams"] },
        {
          ...provide,
          id: "S2",
          topic: "Safety net",
          question: "Which team?",
          module: "base",
          setting: { property: "acc.fallback", shipped: "Desk", in: "Teams" },
          writes: [{ file: "group_role", columns: { group: { from: "answer" }, role: "lead" } }],
        },
        {
          ...ours,
          id: "S3",
          topic: "Hours",
          question: "When?",
          default: "09:00-18:00",
          hours: true,
          writes: [
            {
              file: "span",
              columns: {
                schedule: "ACC",
                name: "Hours",
                start: { from: "answer", as: "opens" },
                end: { from: "answer", as: "closes" },
              },
            },
          ],
        },
        { ...ours, id: "S4", topic: "Holidays", question: "?", default: "Ours", list: "Holidays" },
      ],
    },
    {
      id: "incident",
      title: "Incident",
      minutes: 90,
      who: "Owner",
      breath: "It goes to the right team.",
      listen: "each department",
      built: "hold",
      shows: [{ show: "Payroll is slow", notice: "One ticket" }],
      questions: [
        { ...provide, id: "I1", topic: "Categories", question: "Which?", list: "Categories" },
        {
          ...ours,
          id: "I2",
          topic: "Days",
          question: "How long?",
          default: "7 days",
          module: "hold",
          setting: { property: "acc.days", shipped: "168", number: [1, 60], times: 24 },
          hand: "Change the SLA to match",
        },
        {
          ...ours,
          id: "I3",
          topic: "VIP",
          question: "Lowest?",
          default: "P3",
          module: "hold",
          setting: { property: "acc.vip", shipped: "3", answers: { P3: "3", Off: "off" } },
        },
        {
          ...ours,
          id: "I4",
          topic: "Zone",
          question: "Where?",
          default: "Europe/Madrid",
          module: "hold",
          setting: { property: "acc.zone", shipped: "Europe/Madrid", timeZone: true },
        },
        {
          ...ours,
          id: "I5",
          topic: "Targets",
          question: "Right?",
          default: "4 h",
          list: "Targets",
        },
        { id: "I6", topic: "Closed", question: "Law?", kind: "standard", default: "Stays closed" },
        {
          ...provide,
          id: "I7",
          topic: "Critical",
          question: "Which?",
          none: true,
          exception: true,
          marks: { list: "Teams", column: "Critical?", is: "Yes" },
        },
        { ...provide, id: "I8", topic: "Board", question: "Who?", none: true, hand: "Create it" },
      ],
    },
  ],
  lists: [
    {
      name: "People",
      say: "Everyone",
      existing: true,
      columns: [
        { label: "User ID", example: "ana.ruiz", required: true },
        { label: "Email", required: true, is: "email" },
      ],
      writes: [
        { file: "user", columns: { user_name: { from: "User ID" }, email: { from: "Email" } } },
      ],
    },
    {
      name: "Teams",
      say: "Every team",
      existing: true,
      columns: [
        { label: "Team", required: true },
        { label: "Manager", required: true, in: "People" },
        { label: "Critical?", answers: { Yes: "itil", No: "" } },
      ],
      writes: [
        { file: "group", columns: { name: { from: "Team" }, manager: { from: "Manager" } } },
        {
          file: "group_role",
          when: "Critical?",
          notExisting: ["Team"],
          columns: { group: { from: "Team" }, role: { from: "Critical?" } },
        },
      ],
    },
    {
      name: "Holidays",
      say: "All of them",
      key: ["Holiday", "Date"],
      replaces: { file: "span", where: { type: "exclude" } },
      columns: [
        { label: "Holiday", required: true },
        { label: "Date", required: true, is: "date" },
      ],
      writes: [
        {
          file: "span",
          columns: {
            schedule: "ACC",
            name: { from: "Holiday" },
            type: "exclude",
            start: { from: "Date", as: "dayStart" },
            end: { from: "Date", as: "dayEnd" },
          },
        },
      ],
    },
    {
      name: "Categories",
      say: "Ten at most",
      columns: [{ label: "Category", required: true }],
      writes: [
        {
          file: "choice",
          columns: {
            element: "category",
            value: { from: "Category", as: "code" },
            label: { from: "Category" },
            sequence: { from: "Category", as: "order" },
          },
        },
      ],
    },
    {
      name: "Targets",
      say: "Only those that differ",
      columns: [
        { label: "Target", required: true, answers: { "P1 (15 min)": "ACC P1 (15 min)" } },
        { label: "Hours", required: true, is: "hours" },
      ],
      writes: [
        {
          file: "sla",
          columns: {
            sla: { from: "Target" },
            minutes: { from: "Hours", as: "minutes" },
            name: { from: "Target", as: "retitled", by: "Hours" },
          },
        },
      ],
    },
  ],
};

const SPANS = [
  "schedule,name,type,start,end",
  "ACC,Hours,,2026-01-05 09:00:00,2026-01-05 18:00:00",
  "ACC,Epiphany,exclude,2026-01-06 00:00:00,2026-01-06 23:59:59",
].join("\n");

export const workshopFiles = (
  workshop: unknown = WORKSHOP,
  modules: Readonly<Record<string, unknown>> = MODULES,
) =>
  packFiles({
    pack: { id: "mini", version: "1.0.0", requires: { snagentic: ">=1.0.0" } },
    modules,
    files: {
      "modules/base/data/demo/span.csv": SPANS,
      ...(workshop === null ? {} : { "workshop.yaml": JSON.stringify(workshop) }),
    },
  });

export function workshopWorld(workshop: unknown = WORKSHOP, modules = MODULES) {
  const kept = new Map<string, unknown>();
  const made = new Map<string, ReadonlyMap<string, string>>();
  const world = { git: false };
  const file = (folder: string, pack: string, client: string) =>
    `${folder}/${client}/${pack}-workshop.json`;
  const clients: ClientFolders = {
    clients: async () => [...kept.keys()].map((path) => path.split("/").at(-2) ?? "").sort(),
    file,
    read: async (...at) => {
      const path = file(...at);
      return kept.has(path) ? kept.get(path) : null;
    },
    write: async (folder, pack, client, document) => {
      kept.set(file(folder, pack, client), JSON.parse(JSON.stringify(document)));
    },
    make: async (folder, client, name, files) => {
      made.set(`${folder}/${client}/${name}`, files);
      return `${folder}/${client}/${name}`;
    },
    folders: async (folder, client) =>
      [...made.keys()]
        .filter((path) => path.startsWith(`${folder}/${client}/`))
        .map((path) => ({ name: path.split("/").at(-1) ?? "", path })),
    isInsideGitRepository: async () => world.git,
  };
  const deps = {
    packs: memoryPacks({ mini: workshopFiles(workshop, modules) }),
    templates: {
      parse: (text: string) => {
        const [columns = [], ...rows] = text.split("\n").map((line) => line.split(","));
        return { columns, rows };
      },
    },
    clients,
    folder: "/clients",
  };
  return { deps, kept, made, world };
}
