// A session's story as this client is told it (ADR-0093): their words, the times their own answers
// come to, and in each scene what their answer to its question shows. Pure.
import type { ClientAnswers } from "./answers";
import type { CheckedAnswers } from "./check-answers";
import { rangeOf } from "./check-values";
import { askedIn, type Standing, standingOf } from "./offers";
import {
  filled,
  type Picture,
  type PictureKind,
  type PictureRow,
  type Scene,
  type SessionStory,
  type StoryTime,
  WEEKDAYS,
} from "./story";
import {
  after,
  lengthInWords,
  type Moment,
  minuteOf,
  momentInWords,
  type WorkingHours,
} from "./working-time";
import { questionsOf, type Workshop } from "./workshop";

interface ToldPicture {
  readonly kind: PictureKind;
  readonly title: string;
  readonly note: string | null;
  // Of a clock, the text is when that much of its time has passed.
  readonly rows: readonly PictureRow[];
  readonly buttons: readonly string[];
  // The weekday of each day, the last one being the day it is about.
  readonly days: readonly string[];
}

interface ToldAsk {
  readonly question: string;
  readonly say: string;
  readonly topic: string;
  readonly state: Standing["state"];
  readonly offers: readonly {
    readonly say: string;
    readonly ours: boolean;
    readonly chosen: boolean;
  }[];
  // Their own answer, where no offer says it.
  readonly own: string | null;
}

interface ToldScene extends Omit<Scene, "picture" | "asks"> {
  readonly picture: ToldPicture;
  readonly asks: ToldAsk | null;
}

export interface ToldStory {
  readonly title: string;
  readonly words: readonly {
    readonly id: string;
    readonly say: string;
    readonly value: string;
    readonly choices: readonly string[];
  }[];
  readonly scenes: readonly ToldScene[];
}

interface Teller {
  readonly client: string;
  readonly workshop: Workshop;
  readonly said: ClientAnswers;
  readonly checked: CheckedAnswers;
  // The names a list has.
  readonly names: (list: string) => readonly string[];
}

function openHours(story: SessionStory, { workshop, checked }: Teller): readonly [string, string] {
  const ours = questionsOf(workshop).find((q) => q.id === story.hours)?.default ?? "";
  const theirs = checked.decided.get(story.hours)?.value ?? "";
  return rangeOf(theirs) ?? rangeOf(ours) ?? ["09:00", "18:00"];
}

// Our hours, unless the client's list has a row that says otherwise.
function minutesOf({ hours, list, where, column }: StoryTime, { checked }: Teller): number {
  const row = (checked.lists.get(list ?? "") ?? []).find(({ cells }) =>
    Object.entries(where).every(([label, value]) => cells[label] === value),
  );
  const theirs = Number((row?.cells[column ?? ""] ?? "").replace(",", "."));
  return Math.round((theirs > 0 ? theirs : hours) * 60);
}

function numberOf(id: string, { workshop, checked }: Teller): number {
  const setting = questionsOf(workshop).find((q) => q.id === id)?.setting;
  const theirs = Number(checked.decided.get(id)?.value || Number.NaN);
  return theirs > 0 ? theirs : Number(setting?.shipped) / (setting?.number?.times ?? 1);
}

interface Facts {
  readonly names: ReadonlyMap<string, string>;
  readonly start: Moment;
  // When a share of a time has passed, in words.
  readonly passed: (time: string, share: number) => string;
  readonly count: (id: string) => number;
}

function factsOf(story: SessionStory, teller: Teller): Facts {
  const [opens, closes] = openHours(story, teller);
  const hours: WorkingHours = { opens: minuteOf(opens), closes: minuteOf(closes) };
  const start = { day: story.starts.day, minute: minuteOf(story.starts.at) };
  const minutes = new Map(story.times.map((time) => [time.id, minutesOf(time, teller)]));
  const counts = new Map(story.counts.map((c) => [c.id, numberOf(c.question, teller)]));
  const passed = (time: string, share: number) =>
    momentInWords(after(start, ((minutes.get(time) ?? 0) * share) / 100, hours), start);
  const names = new Map([
    ["client", teller.client],
    ["opens", opens],
    ["closes", closes],
    ...story.words.map(({ id, example }) => [id, teller.said.words[id] ?? example] as const),
    ...[...minutes].flatMap(([id, long]) => [
      [id, passed(id, 100)] as const,
      [`${id}.long`, lengthInWords(long, hours)] as const,
    ]),
    ...story.counts.map(({ id, one, many }) => {
      const count = counts.get(id) ?? 0;
      return [id, `${count} ${count === 1 ? one : many}`] as const;
    }),
  ]);
  return { names, start, passed, count: (id) => counts.get(id) ?? 0 };
}

function toldPicture(picture: Picture, { names, start, passed, count }: Facts): ToldPicture {
  const { kind, of, note } = picture;
  const say = (text: string) => filled(text, names);
  const first = picture.from ?? start.day;
  const length = kind === "days" ? count(of ?? "") + 1 : 0;
  return {
    kind,
    title: say(picture.title),
    note: note === null ? null : say(note),
    rows: picture.rows.map((row) => ({
      ...row,
      name: say(row.name),
      text: kind === "clock" ? passed(of ?? "", row.share ?? 100) : say(row.text),
    })),
    buttons: picture.buttons.map(say),
    days: Array.from({ length }, (_, i) => WEEKDAYS[(first + i) % 7] ?? ""),
  };
}

function toldScene(scene: Scene, facts: Facts, { workshop, said }: Teller): ToldScene {
  const say = (text: string) => filled(text, facts.names);
  const asked = scene.asks === null ? null : askedIn(workshop, scene.asks.question);
  const standing = asked === null ? null : standingOf(asked, said);
  const offers = scene.asks?.offers ?? [];
  const ours = offers.find((offer) => offer.gives.kind === "accept");
  // Until they answer, the scene shows how it is with our answer.
  const theirs = standing?.state === "theirs" ? standing.offer : ours;
  const shown = { ...scene, ...theirs?.shows };
  const { title, who, when, notes, built, module, asks } = scene;
  return {
    title: say(title),
    who: say(who),
    when: say(when),
    says: say(shown.says),
    text: say(shown.text),
    picture: toldPicture(shown.picture, facts),
    asks:
      asks === null || standing === null
        ? null
        : {
            question: asks.question,
            say: say(asks.say),
            topic: asks.topic,
            state: standing.state,
            offers: offers.map((offer) => ({
              say: offer.say,
              ours: offer === ours,
              chosen: offer === standing.offer,
            })),
            own: standing.own,
          },
    notes: notes === null ? null : say(notes),
    built: built === null ? null : say(built),
    module,
  };
}

export function toldStory(story: SessionStory, teller: Teller): ToldStory {
  const facts = factsOf(story, teller);
  return {
    title: story.title,
    words: story.words.map(({ id, say, example, list }) => ({
      id,
      say,
      value: teller.said.words[id] ?? example,
      choices: list === null ? [] : teller.names(list),
    })),
    scenes: story.scenes.map((scene) => toldScene(scene, facts, teller)),
  };
}
