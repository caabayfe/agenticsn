// The workshop of a pack with one client (ADR-0091): read it, keep an answer, and make the files an
// install takes once nothing is open. Nothing here contacts an instance.
import {
  type AnswersChange,
  answersDocument,
  answersFrom,
  type ClientAnswers,
  changedAnswers,
  NO_ANSWERS,
} from "../domain/answers";
import { checkAnswers } from "../domain/check-answers";
import { clientName } from "../domain/client-name";
import { prepareFiles } from "../domain/data-files";
import {
  AnswersUnreadableError,
  ClientFolderError,
  ClientNotFoundError,
  WorkshopOpenError,
} from "../domain/errors";
import { type ListFile, listFiles } from "../domain/list-files";
import { madeAt, madeName } from "../domain/made-files";
import { withOffer, withWords } from "../domain/offers";
import { decisionsPage, handWorkPage } from "../domain/pages";
import { renamed } from "../domain/rename";
import { type Examined, type WorkshopView, workshopView } from "../domain/view";
import type { Workshop } from "../domain/workshop";
import type { ClientFolders } from "../ports";
import { type PackReaders, type PackWorkshop, readWorkshop } from "./read-workshop";

export interface WorkshopDependencies extends PackReaders {
  readonly clients: ClientFolders;
  // Where the person keeps their clients' answers.
  readonly folder: string;
}

export interface ClientWorkshop extends WorkshopView {
  readonly client: string;
  readonly file: string;
}

export interface WorkshopSummary {
  readonly pack: string;
  readonly version: string;
  readonly workshop: Workshop;
  readonly folder: string;
  readonly clients: readonly string[];
  // The Excel files a client's lists come in.
  readonly files: readonly ListFile[];
  // The files made for an install, the newest first.
  readonly made: readonly MadeFiles[];
}

interface MadeFiles {
  readonly client: string;
  // "2027-01-05 09:08"
  readonly at: string;
  readonly folder: string;
}

export interface ClientQuery {
  readonly pack: string;
  readonly client: string;
}

function examine({ workshop, files }: PackWorkshop, said: ClientAnswers) {
  const look = (acceptDefaults: boolean) => {
    const checked = checkAnswers(workshop, said, acceptDefaults);
    const prepared = prepareFiles(workshop, said, checked, files);
    return { checked, prepared, open: [...checked.open, ...prepared.open] };
  };
  return { now: look(false), withDefaults: look(true) };
}

function viewOf(pack: PackWorkshop, client: string, said: ClientAnswers): WorkshopView {
  const { now, withDefaults } = examine(pack, said);
  const examined: Examined = {
    client,
    workshop: pack.workshop,
    files: pack.files,
    said,
    checked: now.checked,
    open: now.open,
    withDefaults: withDefaults.checked,
    openWithDefaults: withDefaults.open.length,
  };
  return workshopView(examined);
}

async function kept(
  { clients, folder }: WorkshopDependencies,
  pack: string,
  client: string,
): Promise<ClientAnswers | null> {
  const document = await clients.read(folder, pack, client);
  const file = clients.file(folder, pack, client);
  if (document === undefined) throw new AnswersUnreadableError(file, "it is not JSON");
  return document === null ? null : answersFrom(document, file);
}

const shown = (
  deps: WorkshopDependencies,
  pack: PackWorkshop,
  client: string,
  said: ClientAnswers,
): ClientWorkshop => ({
  client,
  file: deps.clients.file(deps.folder, pack.pack, client),
  ...viewOf(pack, client, said),
});

async function madeFor(
  { clients, folder }: WorkshopDependencies,
  pack: string,
  client: string,
): Promise<readonly MadeFiles[]> {
  const all = await clients.folders(folder, client);
  return all.flatMap(({ name, path }) => {
    const at = madeAt(pack, name);
    return at === null ? [] : [{ client, at, folder: path }];
  });
}

// The pack's workshop, and the clients it was started with on this computer.
export async function workshopSummary(
  deps: WorkshopDependencies,
  pack: string,
): Promise<WorkshopSummary> {
  const { version, workshop, pack: id } = await readWorkshop(deps, pack);
  const clients = await deps.clients.clients(deps.folder, id);
  const made = await Promise.all(clients.map((client) => madeFor(deps, id, client)));
  return {
    ...{ pack: id, version, workshop, folder: deps.folder, clients },
    files: listFiles(workshop),
    made: made.flat().toSorted((a, b) => b.at.localeCompare(a.at)),
  };
}

// The pack's workshop and what this client said; null when it was never started with them.
async function opened(deps: WorkshopDependencies, query: ClientQuery) {
  const client = clientName(query.client);
  const pack = await readWorkshop(deps, query.pack);
  return { pack, client, said: await kept(deps, pack.pack, client) };
}

// The same, for a client it was started with.
export async function clientAnswers(deps: WorkshopDependencies, query: ClientQuery) {
  const { pack, client, said } = await opened(deps, query);
  if (said === null) throw new ClientNotFoundError(client, deps.folder);
  return { pack, client, said };
}

export async function clientWorkshop(
  deps: WorkshopDependencies,
  query: ClientQuery,
): Promise<ClientWorkshop> {
  const { pack, client, said } = await clientAnswers(deps, query);
  return shown(deps, pack, client, said);
}

// Keeps the client's answers, never inside a git repository.
export async function keepAnswers(
  deps: WorkshopDependencies,
  { pack, client, said }: Awaited<ReturnType<typeof clientAnswers>>,
): Promise<ClientWorkshop> {
  if (await deps.clients.isInsideGitRepository(deps.folder)) {
    throw new ClientFolderError(deps.folder);
  }
  const document = answersDocument(pack.pack, client, said);
  await deps.clients.write(deps.folder, pack.pack, client, document);
  return shown(deps, pack, client, said);
}

// Keeps what changed, or starts the workshop with a client when nothing did. An incomplete answer
// is kept: it shows as open.
export async function saveAnswers(
  deps: WorkshopDependencies,
  query: ClientQuery,
  change: AnswersChange,
): Promise<ClientWorkshop> {
  const { pack, client, said } = await opened(deps, query);
  const { rename, offer, words } = change;
  const changed = changedAnswers(pack.workshop, said ?? NO_ANSWERS, change);
  const named = rename === undefined ? changed : renamed(pack.workshop, changed, rename);
  const offered = offer === undefined ? named : withOffer(pack.workshop, named, offer);
  const next = words === undefined ? offered : withWords(pack.workshop, offered, words);
  return keepAnswers(deps, { pack, client, said: next });
}

export interface FinishedWorkshop {
  readonly client: string;
  // The folder an install takes as the client's own data.
  readonly folder: string;
  readonly files: number;
  readonly hand: readonly string[];
  // The defaults nobody answered.
  readonly silent: readonly string[];
}

export async function finishWorkshop(
  deps: WorkshopDependencies,
  query: ClientQuery & {
    readonly acceptDefaults: boolean;
    // Names the folder made: YYYY-MM-DD-HHMMSS.
    readonly at: string;
  },
): Promise<FinishedWorkshop> {
  const { pack, client, said } = await clientAnswers(deps, query);
  const { now, withDefaults } = examine(pack, said);
  const { checked, prepared, open } = query.acceptDefaults ? withDefaults : now;
  if (open.length > 0) throw new WorkshopOpenError(client, open.length);
  const files = new Map([
    ...prepared.files,
    ["decisions.md", decisionsPage(pack.workshop, client, said, checked)],
    ["hand-work.md", handWorkPage(prepared.hand)],
  ]);
  const name = madeName(pack.pack, query.at);
  return {
    client,
    folder: await deps.clients.make(deps.folder, client, name, files),
    files: files.size,
    hand: prepared.hand.map((work) => work.title),
    silent: [...checked.decided].filter(([, decision]) => decision.silent).map(([id]) => id),
  };
}
