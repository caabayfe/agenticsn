import { createHash } from "node:crypto";
import type { ImportSetWriter, InstanceRecords } from "@snagentic/core";
import { workshopWorld } from "./workshop-pack";

// A client's lists and a small ServiceNow with the pack's loaders (ADR-0092): a row only adds.

const text = (field: string, more: object = {}) => ({ required: true, field, ...more });
const own = { anchors: true, ownOnly: true };

const MODULES = {
  base: {
    label: "Base",
    data: [
      {
        ...{ entity: "user", table: "u_user", target: "sys_user", key: ["user_name"], ...own },
        columns: {
          user_name: text("user_name"),
          email: text("email"),
          manager: { field: "manager", references: "user", by: "user_name" },
        },
      },
      {
        ...{ entity: "group", table: "u_group", target: "sys_user_group", key: ["name"], ...own },
        after: ["user"],
        columns: {
          name: text("name"),
          manager: text("manager", { references: "user", by: "user_name" }),
        },
      },
      {
        ...{ entity: "group_role", table: "u_role", target: "sys_group_has_role" },
        ...{ key: ["group", "role"], after: ["group"] },
        columns: {
          group: text("group", { references: "group" }),
          role: text("role", { by: "name" }),
        },
      },
      {
        ...{ entity: "group_member", table: "u_member", target: "sys_user_grmember" },
        ...{ key: ["group", "user"], after: ["group"] },
        columns: {
          group: text("group", { references: "group" }),
          user: text("user", { references: "user", by: "user_name" }),
        },
      },
      // Found by the loader's own code: nobody can look it up.
      {
        ...{ entity: "map", table: "u_map", target: "sys_decision", key: ["category", "team"] },
        after: ["group"],
        columns: { category: text("condition"), team: text("condition") },
      },
      { entity: "sla", table: "u_sla", target: "contract_sla", key: ["sla"], columns: { sla: {} } },
    ],
  },
  extra: {
    label: "Extra",
    data: [
      {
        ...{ entity: "choice", table: "u_choice", target: "sys_choice", key: ["element", "value"] },
        columns: { element: text("element"), value: text("value"), label: text("label") },
      },
    ],
  },
  tour: {
    label: "Tour",
    demo: true,
    data: [{ entity: "story", table: "u_story", key: ["name"], columns: { name: {} } }],
  },
};

const list = (name: string, columns: object[], writes: object[], more: object = {}) => ({
  ...{ name, say: name, columns, ...more },
  ...(writes.length === 0 ? {} : { writes }),
});
const col = (label: string, more: object = {}) => ({ label, required: true, ...more });

const LISTS = [
  list(
    "People",
    [col("User ID"), col("Email", { is: "email" }), { label: "Manager", in: "People" }],
    [
      {
        file: "user",
        columns: {
          user_name: { from: "User ID" },
          email: { from: "Email" },
          manager: { from: "Manager" },
        },
      },
    ],
  ),
  list(
    "Teams",
    [
      col("Team"),
      col("Manager", { in: "People" }),
      { label: "Agents?", answers: { Yes: "itil", No: "" } },
    ],
    [
      { file: "group", columns: { name: { from: "Team" }, manager: { from: "Manager" } } },
      {
        file: "group_role",
        when: "Agents?",
        columns: { group: { from: "Team" }, role: { from: "Agents?" } },
      },
    ],
  ),
  list(
    "Members",
    [col("Team", { in: "Teams" }), col("Person", { in: "People" })],
    [{ file: "group_member", columns: { group: { from: "Team" }, user: { from: "Person" } } }],
    { key: ["Team", "Person"] },
  ),
  list(
    "Categories",
    [col("Category"), col("Team", { in: "Teams" })],
    [
      {
        file: "choice",
        columns: {
          element: "category",
          value: { from: "Category", as: "code" },
          label: { from: "Category" },
        },
      },
      {
        file: "map",
        columns: { category: { from: "Category", as: "code" }, team: { from: "Team" } },
      },
    ],
  ),
  list("Targets", [col("Target")], [{ file: "sla", columns: { sla: { from: "Target" } } }]),
  list("Rotas", [col("Team", { in: "Teams" }), col("Order")], []),
];

const WORKSHOP = {
  title: "Lists",
  sessions: [
    {
      ...{ id: "kickoff", title: "Kick-off", minutes: 60, who: "Sponsor", always: true },
      questions: [
        {
          ...{ id: "L1", topic: "Lists", question: "Which?", kind: "provide" },
          list: LISTS.map((l) => l.name),
        },
      ],
    },
  ],
  lists: LISTS,
};

type Row = Record<string, string>;
const lower = (value: string | undefined) => (value ?? "").toLowerCase();
const anchor = (entity: string, key: string) =>
  createHash("sha256").update(`anchor/mini/base/${entity}/${key}`).digest("hex").slice(0, 32);

export function listsWorld(modules: readonly string[] = ["base", "extra"]) {
  const world = workshopWorld(WORKSHOP, MODULES as unknown as never);
  // The client's own records, by table; a name of another record is written as group.name.
  const tables: Record<string, Row[]> = {
    sys_user: [
      {
        sys_id: "u1",
        user_name: "eva",
        name: "Eva Ruiz",
        email: "eva@example.com",
        last_login: "2026-12-01",
      },
      { sys_id: "u2", user_name: "l.marti", email: "leo@example.com", last_login: "" },
    ],
    sys_user_group: [{ sys_id: "g1", name: "Network" }],
    sys_user_grmember: [{ sys_id: "m1", "group.name": "Network", "user.user_name": "eva" }],
    sys_choice: [{ sys_id: "c1", element: "category", value: "mail" }],
  };
  const asked: { table: string; field: string; values: readonly string[]; same: unknown }[] = [];
  const posted: string[] = [];
  // What each row says of a person's yes to it.
  const marks: string[] = [];
  const records: InstanceRecords = {
    find: async ({ table, same, field, values, fields }) => {
      asked.push({ table, field, values, same });
      const wanted = values.map(lower);
      return (tables[table] ?? [])
        .filter((r) => wanted.includes(lower(r[field])))
        .filter((r) => same.every((s) => lower(r[s.field]) === lower(s.value)))
        .map((r) => Object.fromEntries(["sys_id", field, ...fields].map((f) => [f, r[f] ?? ""])));
    },
  };
  const LOADERS: Record<string, readonly [table: string, entity: string, fields: Row]> = {
    u_user: ["sys_user", "user", { user_name: "u_user_name", email: "u_email" }],
    u_group: ["sys_user_group", "group", { name: "u_name" }],
    u_role: ["sys_group_has_role", "", { "group.name": "u_group", "role.name": "u_role" }],
    u_member: ["sys_user_grmember", "", { "group.name": "u_group", "user.user_name": "u_user" }],
    u_choice: ["sys_choice", "", { element: "u_element", value: "u_value" }],
    u_map: ["sys_decision", "", { category: "u_category", team: "u_team" }],
  };
  const refuse = new Set<string>();
  const importer: ImportSetWriter = {
    post: async (table, row) => {
      const [target, entity, fields] = LOADERS[table] ?? ["", "", {}];
      const made = Object.fromEntries(
        Object.entries(fields).map(([field, from]) => [field, row[from] ?? ""]),
      );
      const key = Object.values(made)[0] ?? "";
      posted.push(`${table}: ${Object.values(made).join(" / ")}`);
      marks.push(`${table}: ${row["u_confirmed"] ?? ""}`);
      if (refuse.has(key)) return { status: "error", sysId: "", message: "no such field" };
      const all = tables[target] ?? [];
      tables[target] = all;
      const same = entity === "" ? Object.keys(made) : Object.keys(made).slice(0, 1);
      if (all.some((r) => same.every((f) => lower(r[f]) === lower(made[f])))) {
        return { status: "ignored", sysId: "x" };
      }
      const sysId = entity === "" ? `${target}-${all.length}` : anchor(entity, key);
      all.push({ ...made, sys_id: sysId });
      return { status: "inserted", sysId };
    },
  };
  const installed = {
    installedModules: async () => modules.map((module) => ({ module })),
  };
  return {
    ...world,
    deps: { ...world.deps, records, importer, installed },
    ...{ tables, asked, posted, marks, refuse },
  };
}
