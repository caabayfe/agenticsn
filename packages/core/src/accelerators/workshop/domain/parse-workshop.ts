// Reads a pack's workshop.yaml, already parsed, and names everything wrong with its shape. Whether
// what it names exists in the pack is check-workshop.ts' to say.
import { type Fields, fieldsOf, trimmedText } from "../../../kernel/untyped";
import { parseLists } from "./parse-lists";
import { choices, entries, known, needed, optional, type Say, texts } from "./parse-parts";
import { parseStory } from "./parse-story";
import { parseWrites } from "./parse-writes";
import {
  type Question,
  type QuestionKind,
  type QuestionSetting,
  type Session,
  WORKSHOP_KINDS,
  type Workshop,
} from "./workshop";

const SETTING = ["property", "shipped", "answers", "number", "times", "in", "timeZone", "text"];

function numberOf(fields: Fields, say: Say): QuestionSetting["number"] {
  const declared = fields["number"];
  if (declared === undefined) return null;
  const [least, most] = Array.isArray(declared) ? declared : [];
  const times = fields["times"] ?? 1;
  if (typeof least === "number" && typeof most === "number" && typeof times === "number") {
    return { least, most, times };
  }
  say("number is the least and the most, such as [1, 60]");
  return null;
}

function settingOf(value: unknown, say: Say): QuestionSetting | null {
  if (value === undefined) return null;
  const fields = fieldsOf(value) ?? {};
  known(fields, SETTING, say);
  return {
    property: needed(fields, "property", say),
    shipped: trimmedText(fields["shipped"]),
    answers: choices(fields, "answers", say),
    number: numberOf(fields, say),
    in: optional(fields, "in"),
    timeZone: fields["timeZone"] === true,
  };
}

function marksOf(value: unknown, say: Say): Question["marks"] {
  if (value === undefined) return null;
  const fields = fieldsOf(value) ?? {};
  known(fields, ["list", "column", "is"], say);
  return {
    list: needed(fields, "list", say),
    column: needed(fields, "column", say),
    is: needed(fields, "is", say),
  };
}

function ifNoneOf(value: unknown, say: Say): Question["ifNone"] {
  if (value === undefined) return null;
  const fields = fieldsOf(value) ?? {};
  known(fields, ["hand", "rulesOut"], say);
  return { hand: optional(fields, "hand"), rulesOut: texts(fields["rulesOut"]) };
}

const isKind = (text: string): text is QuestionKind => WORKSHOP_KINDS.some((k) => k === text);

function kindOf(fields: Fields, say: Say): QuestionKind {
  const kind = trimmedText(fields["kind"]);
  if (isKind(kind)) return kind;
  say(`kind is ${WORKSHOP_KINDS.join(", ")}`);
  return "provide";
}

const QUESTION = [
  ..."id topic question kind default why who module exception".split(" "),
  ..."setting hours marks list writes hand none ifNone".split(" "),
];

function questionOf(value: unknown, all: Say): Question {
  const fields = fieldsOf(value) ?? {};
  const id = needed(fields, "id", all);
  const say: Say = (problem) => all(`${id}: ${problem}`);
  known(fields, QUESTION, say);
  return {
    id,
    topic: needed(fields, "topic", say),
    question: needed(fields, "question", say),
    kind: kindOf(fields, say),
    default: optional(fields, "default"),
    why: optional(fields, "why"),
    who: optional(fields, "who"),
    module: optional(fields, "module"),
    exception: fields["exception"] === true,
    setting: settingOf(fields["setting"], say),
    hours: fields["hours"] === true,
    marks: marksOf(fields["marks"], say),
    lists: texts(fields["list"]),
    writes: parseWrites(fields["writes"], say),
    hand: optional(fields, "hand"),
    none: fields["none"] === true,
    ifNone: ifNoneOf(fields["ifNone"], say),
  };
}

const SESSION =
  "id title minutes who breath caution listen built always shows story questions".split(" ");

function sessionOf(value: unknown, all: Say): Session {
  const fields = fieldsOf(value) ?? {};
  const id = needed(fields, "id", all);
  const say: Say = (problem) => all(`session ${id}: ${problem}`);
  known(fields, SESSION, say);
  const { minutes } = fields;
  if (typeof minutes !== "number") say("needs minutes");
  return {
    id,
    title: needed(fields, "title", say),
    minutes: typeof minutes === "number" ? minutes : 0,
    who: needed(fields, "who", say),
    breath: optional(fields, "breath"),
    caution: optional(fields, "caution"),
    listen: optional(fields, "listen"),
    built: optional(fields, "built"),
    always: fields["always"] === true,
    shows: entries(fields["shows"]).map((story) => ({
      show: needed(story, "show", say),
      notice: needed(story, "notice", say),
    })),
    story: parseStory(fields["story"], say),
    questions: entries(fields["questions"]).map((q) => questionOf(q, say)),
  };
}

const TOP = "title prepare agenda differently promise sessions lists".split(" ");

export function parseWorkshop(document: unknown): {
  readonly workshop: Workshop;
  readonly problems: readonly string[];
} {
  const problems: string[] = [];
  const say: Say = (problem) => problems.push(problem);
  const fields = fieldsOf(document) ?? {};
  known(fields, TOP, say);
  const workshop: Workshop = {
    title: needed(fields, "title", say),
    prepare: texts(fields["prepare"]),
    agenda: entries(fields["agenda"]).map((part) => ({
      at: needed(part, "at", say),
      what: needed(part, "what", say),
      how: needed(part, "how", say),
    })),
    differently: texts(fields["differently"]),
    promise: texts(fields["promise"]),
    sessions: entries(fields["sessions"]).map((s) => sessionOf(s, say)),
    lists: parseLists(fields["lists"], say),
  };
  if (workshop.sessions.length === 0) say("needs sessions");
  return { workshop, problems };
}
