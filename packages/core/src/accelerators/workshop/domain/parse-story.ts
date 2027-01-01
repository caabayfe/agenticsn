// Reads the story of a session of a workshop.yaml (ADR-0093), and names what is wrong with its shape.
import { type Fields, fieldsOf, trimmedText } from "../../../kernel/untyped";
import type { Length } from "./length";
import { choices, entries, known, needed, optional, type Say, texts } from "./parse-parts";
import {
  type Offer,
  PICTURES,
  type Picture,
  type PictureKind,
  type Scene,
  type SceneAsk,
  type SessionStory,
  type Shown,
  workingDay,
} from "./story";

const keys = (names: string): readonly string[] => names.split(" ");
const isPicture = (text: string): text is PictureKind => PICTURES.some((kind) => kind === text);

function kindOf(fields: Fields, say: Say): PictureKind {
  const kind = trimmedText(fields["kind"]);
  if (isPicture(kind)) return kind;
  say(`a picture is ${PICTURES.join(", ")}`);
  return "ticket";
}

function pictureOf(value: unknown, say: Say): Picture {
  const fields = fieldsOf(value) ?? {};
  known(fields, keys("kind title note of from rows buttons"), say);
  const from = workingDay(trimmedText(fields["from"]));
  if (fields["from"] !== undefined && from < 0) say("a picture starts from a working day");
  return {
    kind: kindOf(fields, say),
    title: needed(fields, "title", say),
    note: optional(fields, "note"),
    of: optional(fields, "of"),
    from: from < 0 ? null : from,
    rows: entries(fields["rows"]).map((row) => {
      known(row, keys("name text share mark"), say);
      const share = row["share"];
      return {
        name: trimmedText(row["name"]),
        text: trimmedText(row["text"]),
        share: typeof share === "number" ? share : null,
        mark: row["mark"] === true,
      };
    }),
    buttons: texts(fields["buttons"]),
  };
}

const GIVES = ["accept", "value", "row", "change"];

function givesOf(fields: Fields, say: Say): Offer["gives"] {
  if (GIVES.filter((key) => fields[key] !== undefined).length !== 1) {
    say(`gives one of ${GIVES.join(", ")}`);
  }
  if (fields["value"] !== undefined) {
    return { kind: "value", value: trimmedText(fields["value"]) };
  }
  const row = choices(fields, "row", say);
  if (row !== null) return { kind: "row", row };
  return { kind: fields["change"] === true ? "change" : "accept" };
}

function showsOf(value: unknown, say: Say): Partial<Shown> {
  const fields = fieldsOf(value) ?? {};
  known(fields, keys("says text picture"), say);
  const [says, text] = [optional(fields, "says"), optional(fields, "text")];
  return {
    ...(says === null ? {} : { says }),
    ...(text === null ? {} : { text }),
    ...(fields["picture"] === undefined ? {} : { picture: pictureOf(fields["picture"], say) }),
  };
}

function asksOf(value: unknown, say: Say): SceneAsk | null {
  if (value === undefined) return null;
  const fields = fieldsOf(value) ?? {};
  known(fields, keys("question say topic offers"), say);
  return {
    question: needed(fields, "question", say),
    say: needed(fields, "say", say),
    topic: needed(fields, "topic", say),
    offers: entries(fields["offers"]).map((offer) => {
      const named = needed(offer, "say", say);
      const about: Say = (problem) => say(`the offer ${named} ${problem}`);
      known(offer, ["say", ...GIVES, "shows"], about);
      return { say: named, gives: givesOf(offer, about), shows: showsOf(offer["shows"], about) };
    }),
  };
}

const SCENE = keys("title who when says text picture asks notes built module");

function sceneOf(fields: Fields, all: Say): Scene {
  const title = needed(fields, "title", all);
  const say: Say = (problem) => all(`scene ${title}: ${problem}`);
  known(fields, SCENE, say);
  return {
    title,
    who: needed(fields, "who", say),
    when: needed(fields, "when", say),
    says: needed(fields, "says", say),
    text: needed(fields, "text", say),
    picture: pictureOf(fields["picture"], say),
    asks: asksOf(fields["asks"], say),
    notes: optional(fields, "notes"),
    built: optional(fields, "built"),
    module: optional(fields, "module"),
  };
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

function startsOf(value: unknown, say: Say): SessionStory["starts"] {
  const fields = fieldsOf(value) ?? {};
  const day = workingDay(trimmedText(fields["day"]));
  const at = trimmedText(fields["at"]);
  if (day < 0 || !CLOCK.test(at)) {
    say('starts on a working day at a time, such as { day: Tuesday, at: "09:02" }');
    return { day: 0, at: "09:00" };
  }
  return { day, at };
}

// Entries by their own name: { service: { … } }.
const byName = (value: unknown): readonly (readonly [string, Fields])[] =>
  Object.entries(fieldsOf(value) ?? {}).map(([id, fields]) => [id, fieldsOf(fields) ?? {}]);

const wordsOf = (value: unknown, say: Say): SessionStory["words"] =>
  byName(value).map(([id, word]) => ({
    id,
    say: needed(word, "say", say),
    example: needed(word, "example", say),
    list: optional(word, "list"),
  }));

function longOf(id: string, { hours, days }: Fields, say: Say): Length {
  const given = (count: unknown): count is number => typeof count === "number" && count > 0;
  if (given(hours) && days === undefined) return { count: hours, unit: "hour" };
  if (given(days) && hours === undefined) return { count: days, unit: "day" };
  say(`the time ${id} needs hours, or days: one of them`);
  return { count: 1, unit: "hour" };
}

const timesOf = (value: unknown, say: Say): SessionStory["times"] =>
  byName(value).map(([id, time]) => {
    return {
      id,
      long: longOf(id, time, say),
      list: optional(time, "list"),
      where: choices(time, "where", say) ?? {},
      column: optional(time, "column"),
    };
  });

const countsOf = (value: unknown, say: Say): SessionStory["counts"] =>
  byName(value).map(([id, count]) => ({
    id,
    question: needed(count, "question", say),
    one: needed(count, "one", say),
    many: needed(count, "many", say),
  }));

export function parseStory(value: unknown, all: Say): SessionStory | null {
  if (value === undefined) return null;
  const say: Say = (problem) => all(`its story: ${problem}`);
  const fields = fieldsOf(value) ?? {};
  known(fields, keys("title starts hours words times counts scenes"), say);
  const story: SessionStory = {
    title: needed(fields, "title", say),
    starts: startsOf(fields["starts"], say),
    hours: needed(fields, "hours", say),
    words: wordsOf(fields["words"], say),
    times: timesOf(fields["times"], say),
    counts: countsOf(fields["counts"], say),
    scenes: entries(fields["scenes"]).map((scene) => sceneOf(scene, say)),
  };
  if (story.scenes.length === 0) say("needs scenes");
  return story;
}
