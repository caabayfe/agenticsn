// What the person answers before an install is planned. Which questions there are comes from
// `accelerator status` (its needs); this only holds the answers and turns them into the
// install's input.
import type { InstallInput, Need, Status } from "./api";
import type { Limit } from "./limits";
import type { Picks } from "./picks";

export interface Answers {
  // The licences the client has, of those the selection needs.
  readonly licences: readonly string[];
  // The person said the client has none of them. No tick at all is a question not answered: an
  // install planned on it leaves out what was chosen (ADR-0078).
  readonly noLicences: boolean;
  // The client's own data from a folder, or the pack's fictional demo data. Neither is chosen
  // for the person: demo is asked for, never a default (owner, 2026-12-20).
  readonly data: "demo" | "folder" | null;
  readonly folder: string;
  // The person said the instance is not a client's. Asked each time the demo data is chosen.
  readonly notClient: boolean;
  readonly domain: string;
  // What was picked by process, with the licences answered there (ADR-0080); null for an install
  // that did not start from the processes.
  readonly picks: Picks | null;
  // What the set-up may do without asking again (ADR-0082). Never remembered.
  readonly allow: readonly Limit[];
}

export const NO_ANSWERS: Answers = {
  licences: [],
  noLicences: false,
  data: null,
  folder: "",
  notClient: false,
  domain: "",
  picks: null,
  allow: [],
};

// The selection's demo modules, as status names them: installed only with the demo data.
export const demoModules = (need: Need): readonly string[] => need.demo?.modules ?? [];

// The demo data waits for whose instance it is. The client's own data waits for its folder,
// and for a selection without demo modules: the plan would refuse them (ADR-0048).
function dataOpen(need: Need, answers: Answers, folderGiven: boolean): boolean {
  if (answers.data === "demo") return !answers.notClient;
  return answers.data === null || !folderGiven || demoModules(need).length > 0;
}

const open = (need: Need, answers: Answers, folderGiven: boolean): boolean => {
  if (need.kind === "sign-in") return true;
  if (need.kind === "licences") return answers.licences.length === 0 && !answers.noLicences;
  if (need.kind === "data-source") return dataOpen(need, answers, folderGiven);
  return need.kind === "domain" && answers.domain === "";
};

// The needs the person has not answered yet: the plan waits for them. The form's own field
// requires the folder's text, so the form asks with `folderGiven` true.
export const unanswered = (
  status: Pick<Status, "needs">,
  answers: Answers,
  folderGiven = answers.folder.trim() !== "",
): Need["kind"][] =>
  status.needs.filter((need) => open(need, answers, folderGiven)).map((need) => need.kind);

function dataOf(answers: Answers): Pick<InstallInput, "demo" | "data"> {
  if (answers.data === "demo") return { demo: true };
  return answers.data === "folder" ? { data: answers.folder.trim() } : {};
}

// The plan's input: the ticked modules and the answers to what status asked. It syncs first,
// so the plan reads the instance as it is now.
export function installInput(
  target: { readonly pack: string; readonly instance: string; readonly modules: readonly string[] },
  asked: { readonly status: Pick<Status, "needs" | "licences">; readonly answers: Answers },
): InstallInput {
  const needs = new Set(asked.status.needs.map((need) => need.kind));
  const { answers, status } = asked;
  // Answered with the processes, they are not a need any more, and the plan still filters by them.
  const stated = answers.picks !== null && status.licences.length > 0;
  return {
    pack: target.pack,
    instance: target.instance,
    modules: [...target.modules],
    ...(needs.has("licences") || stated ? { licences: [...answers.licences] } : {}),
    ...(needs.has("data-source") ? dataOf(answers) : {}),
    ...(needs.has("domain") && answers.domain !== "" ? { domain: answers.domain } : {}),
    sync: true,
  };
}
