// What the person answers before an install is planned. Which questions there are comes from
// `accelerator status` (its needs); this only holds the answers and turns them into the
// install's input.
import type { InstallInput, Need, Status } from "./api";

export interface Answers {
  // The licences the client has, of those the selection needs. None ticked is an answer.
  readonly licences: readonly string[];
  // The pack's fictional demo data, or the client's own from a folder.
  readonly data: "demo" | "folder" | null;
  readonly folder: string;
  readonly domain: string;
}

export const NO_ANSWERS: Answers = { licences: [], data: null, folder: "", domain: "" };

const open = (need: Need, answers: Answers, folderGiven: boolean): boolean => {
  if (need.kind === "sign-in") return true;
  if (need.kind === "data-source") {
    return answers.data === null || (answers.data === "folder" && !folderGiven);
  }
  return need.kind === "domain" && answers.domain === "";
};

// The needs the person has not answered yet: the plan waits for them. The form's own field
// requires the folder's text, so the form asks with `folderGiven` true.
export const unanswered = (
  status: Status,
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
  asked: { readonly status: Status; readonly answers: Answers },
): InstallInput {
  const needs = new Set(asked.status.needs.map((need) => need.kind));
  const { answers } = asked;
  return {
    pack: target.pack,
    instance: target.instance,
    modules: [...target.modules],
    ...(needs.has("licences") ? { licences: [...answers.licences] } : {}),
    ...(needs.has("data-source") ? dataOf(answers) : {}),
    ...(needs.has("domain") && answers.domain !== "" ? { domain: answers.domain } : {}),
    sync: true,
  };
}
