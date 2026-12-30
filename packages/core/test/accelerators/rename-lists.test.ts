import { describe, expect, it } from "bun:test";
import { type ClientAnswers, NO_ANSWERS } from "../../src/accelerators/workshop/domain/answers";
import { parseWorkshop } from "../../src/accelerators/workshop/domain/parse-workshop";
import { renamed } from "../../src/accelerators/workshop/domain/rename";
import { WORKSHOP } from "../support/workshop-pack";

// A name changed to the one ServiceNow has, wherever the client used it (ADR-0092).

const MEMBERS = {
  name: "Team members",
  say: "One row for each person in each team",
  key: ["Team", "Person"],
  columns: [
    { label: "Team", required: true, in: "Teams" },
    { label: "Person", required: true, in: "People" },
  ],
  writes: [],
};

const { workshop } = parseWorkshop({ ...WORKSHOP, lists: [...WORKSHOP.lists, MEMBERS] });

const rename = (said: Partial<ClientAnswers>, list: string, from: string, to: string) => {
  if (workshop === null) throw new Error("the test's workshop is not read");
  return renamed(workshop, { ...NO_ANSWERS, ...said }, { list, from, to });
};

const member = (Team: string, Person: string) => ({ Team, Person });

describe("a name changed in every place", () => {
  const Teams = [{ Team: "Service Desk", Manager: "ana" }];

  it("reaches the answer that names the team, however it was written, and no other", () => {
    const answers = {
      S2: { answer: "change", value: "service desk", comment: "ours" },
      I2: { answer: "change", value: "Service Desk", comment: "" },
    } as const;
    expect(
      rename({ answers, lists: { Teams } }, "Teams", "Service Desk", "IT Desk").answers,
    ).toEqual({ S2: { answer: "change", value: "IT Desk", comment: "ours" }, I2: answers.I2 });
  });

  it("leaves one membership of a person who was in the team under both names", () => {
    const lists = {
      People: [{ "User ID": "leo" }, { "User ID": "leo.m" }],
      "Team members": [member("Desk", "leo"), member("Desk", "leo.m"), member("Net", "leo")],
    };
    expect(rename({ lists }, "People", "leo", "leo.m").lists).toMatchObject({
      People: [{ "User ID": "leo.m" }],
      "Team members": [member("Desk", "leo.m"), member("Net", "leo.m")],
    });
  });

  it("keeps rows that repeat for another reason: the person sees and corrects those", () => {
    const twice = [member("Net", "ana"), member("Net", "ana")];
    const lists = { People: [{ "User ID": "leo" }], "Team members": twice };
    expect(rename({ lists }, "People", "leo", "leo.m").lists["Team members"]).toEqual(twice);
  });
});
