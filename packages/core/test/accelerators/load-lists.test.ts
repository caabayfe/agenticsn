import { describe, expect, it } from "bun:test";
import { clientWorkshop, compareLists, loadLists, saveAnswers } from "@snagentic/core";
import { listsWorld } from "../support/lists-world";

// A client's lists on an instance that is in use: they only add (ADR-0092, decision 6).

const ACME = { pack: "mini", client: "Acme" };
const at = "2026-12-29-101500";

type Lists = Record<string, string[][]>;

const LISTS: Lists = {
  People: [
    ["ana", "ana@example.com", "zoe"],
    ["zoe", "zoe@example.com", ""],
    ["EVA", "changed@example.com", "ana"],
  ],
  Teams: [
    ["Field", "ana", "Yes"],
    ["network", "ana", "Yes"],
  ],
  Members: [
    ["Field", "ana"],
    ["Field", "eva"],
    ["Network", "eva"],
    ["Network", "ana"],
  ],
  Categories: [
    ["Mail", "Field"],
    ["Phones", "Field"],
  ],
  Targets: [["P1"]],
  Rotas: [["Field", "Ana first"]],
};

async function acme(lists: Lists = LISTS, modules?: string[]) {
  const world = listsWorld(modules);
  await saveAnswers(world.deps, ACME, {});
  for (const [name, table] of Object.entries(lists)) {
    await saveAnswers(world.deps, ACME, { list: { name, table, row: null, replace: true } });
  }
  const signal = new AbortController().signal;
  const query = { ...ACME, instance: "dev", distinct: [] as string[], signal };
  const compare = async (more: object = {}) => {
    const { lists: found } = await compareLists(world.deps, { ...query, ...more });
    return Object.fromEntries(
      found.map((l) => [
        l.name,
        l.kind === "add"
          ? l.rows.map(({ name, outcome }) =>
              "why" in outcome
                ? `${name}: ${outcome.kind}, ${outcome.why}`
                : "other" in outcome
                  ? `${name}: ${outcome.kind} of ${outcome.other}`
                  : `${name}: ${outcome.kind}`,
            )
          : l.kind,
      ]),
    );
  };
  const load = (more: object = {}) =>
    loadLists(world.deps, {
      ...{ ...query, at, confirm: true, domain: { separated: false } as never },
      ...more,
    });
  return { ...world, compare, load };
}

describe("a client's lists compared with their instance", () => {
  it("say what is new, what is there and what an administrator decides", async () => {
    const { compare } = await acme();
    expect(await compare()).toEqual({
      People: ["ana: new", "zoe: new", "EVA: there"],
      Teams: [
        "Field: new",
        "network: left, Network is a team the client already has: it keeps the access it has",
      ],
      Members: [
        "Field / ana: new",
        "Field / EVA: left, eva already uses ServiceNow: joining the team gives them its access",
        "network / EVA: there",
        "network / ana: left, Network is a team the client already has: joining it gives its access",
      ],
      Categories: ["Mail: check", "Phones: new"],
      Targets: "install",
      Rotas: "hand",
    });
  });

  it("only read, a batch of names at a time", async () => {
    const { compare, asked, posted, tables } = await acme();
    const before = JSON.stringify(tables);
    await compare();
    expect(JSON.stringify(tables)).toBe(before);
    expect(posted).toEqual([]);
    expect(asked.map((a) => `${a.table}.${a.field}`)).toEqual([
      "sys_user.user_name",
      "sys_user_group.name",
      "sys_group_has_role.group.name",
      "sys_user_grmember.user.user_name",
      "sys_choice.value",
      "sys_user.email",
    ]);
    expect(asked.at(4)).toMatchObject({ same: [{ field: "element", value: "category" }] });
  });

  it("may name what ServiceNow has without a row of its own, and says who it does not know", async () => {
    const { compare, deps } = await acme({
      Teams: [
        ["Field", "Eva", ""],
        ["Lab", "nobody", ""],
      ],
      Members: [["Lab", "eva"]],
    });
    const wrong = 'Manager: "nobody" is not on the list People';
    expect(await compare()).toMatchObject({
      Teams: ["Field: new", `Lab: wrong, ${wrong}, and ServiceNow does not have it`],
      Members: ["Lab / eva: wrong, waits for Lab in Teams"],
    });
    const { lists } = await clientWorkshop(deps, ACME);
    expect(lists.find((l) => l.name === "Teams")?.open).toEqual([
      { row: 2, what: wrong, unknown: true },
    ]);
  });

  it("ask whether somebody with the same email is the same person", async () => {
    const { compare } = await acme({
      People: [["leo", "LEO@example.com", ""]],
      Teams: [["Field", "leo", ""]],
    });
    expect(await compare()).toMatchObject({
      People: ["leo: double of l.marti"],
      Teams: ["Field: wrong, waits for leo in People"],
    });
    expect(await compare({ distinct: ["leo"] })).toMatchObject({
      People: ["leo: new"],
      Teams: ["Field: new"],
    });
  });

  it("wait where the module that takes them is not installed", async () => {
    const { compare } = await acme(LISTS, ["base"]);
    expect(await compare()).toMatchObject({ Categories: "later", Targets: "install" });
  });
});

describe("a client's lists added to their instance", () => {
  it("add what is new, change nothing that is there, and add nothing the second time", async () => {
    const { load, compare, tables, posted, made } = await acme();
    const mine = JSON.stringify([tables["sys_user"], tables["sys_user_group"]]).slice(1, -2);
    const told: string[] = [];
    const first = await load({ loading: (what: string, n: number) => told.push(`${what} ${n}`) });
    expect(first.complete).toBe(true);
    expect(posted).toEqual([
      // Zoe is Ana's manager: she comes first.
      "u_user: zoe / zoe@example.com",
      "u_user: ana / ana@example.com",
      "u_group: Field",
      "u_role: Field / itil",
      "u_member: Field / ana",
      "u_map: mail / Field",
      "u_map: phones / Field",
      "u_choice: category / phones",
    ]);
    expect(told).toEqual([
      "user 2",
      "group 1",
      "group_role 1",
      "group_member 1",
      "map 2",
      "choice 1",
    ]);
    expect(Object.fromEntries(first.lists.map((l) => [l.name, l.added]))).toEqual({
      People: ["zoe", "ana"],
      Teams: ["Field"],
      Members: ["Field / ana"],
      Categories: ["Mail", "Phones"],
      Targets: [],
      Rotas: [],
    });
    expect(first.lists[2]?.left.map((l) => l.name)).toEqual(["Field / EVA", "network / ana"]);
    expect(first.folder).toBe("/clients/Acme/mini-added-2026-12-29-101500");
    const kept =
      made
        .get(first.folder ?? "")
        ?.get("added.csv")
        ?.split("\n") ?? [];
    expect(kept).toHaveLength(10);
    expect(kept[1]).toStartWith('"sys_user","zoe","');
    expect(JSON.stringify([tables["sys_user"], tables["sys_user_group"]])).toContain(
      mine.split("]")[0] ?? "",
    );

    expect(await compare()).toMatchObject({
      People: ["ana: there", "zoe: there", "EVA: there"],
      Categories: ["Mail: check", "Phones: check"],
    });
    posted.length = 0;
    const second = await load();
    expect(second).toMatchObject({ added: [], folder: null, complete: true });
    expect(posted).toEqual(["u_map: mail / Field", "u_map: phones / Field"]);
  });

  it("go on after a row the instance refuses, and name it", async () => {
    const { load, refuse } = await acme({
      People: [
        ["ana", "a@b.co", ""],
        ["zoe", "z@b.co", ""],
      ],
    });
    refuse.add("ana");
    const { lists, complete } = await load();
    expect(complete).toBe(false);
    expect(lists[0]).toMatchObject({ added: ["zoe"], failed: [{ name: "ana" }] });
    refuse.clear();
    expect((await load()).lists[0]?.added).toEqual(["ana"]);
  });

  it("leave out rows to correct, and add the others", async () => {
    const { load } = await acme({
      People: [
        ["ana", "nowhere", ""],
        ["zoe", "z@b.co", "ana"],
        ["eli", "e@b.co", ""],
      ],
    });
    expect((await load()).lists[0]?.added).toEqual(["eli"]);
  });

  it("need a yes", async () => {
    const { load, posted } = await acme();
    await expect(load({ confirm: false })).rejects.toThrow("needs explicit confirmation");
    expect(posted).toEqual([]);
  });
});
