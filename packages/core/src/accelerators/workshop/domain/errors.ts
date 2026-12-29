import { SnagenticError } from "../../../kernel/errors";

export class NoWorkshopError extends SnagenticError {
  constructor(pack: string) {
    super(
      "no-workshop",
      "precondition",
      `accelerator pack ${pack} has no client workshop`,
      "use a version of the pack that has a workshop.yaml",
    );
  }
}

export class InvalidWorkshopError extends SnagenticError {
  constructor(pack: string, problems: readonly string[]) {
    super(
      "invalid-workshop",
      "precondition",
      `the workshop of accelerator pack ${pack} is not valid: ${problems.join("; ")}`,
      "fix workshop.yaml where the pack lives, then run the command again",
    );
  }
}

export class ClientNotFoundError extends SnagenticError {
  constructor(client: string, folder: string) {
    super(
      "client-not-found",
      "usage",
      `no workshop was started for ${client} in ${folder}`,
      "start it with snagentic workshop save <pack> <client>, or check the client's name",
    );
  }
}

export class AnswersUnreadableError extends SnagenticError {
  constructor(file: string, why: string) {
    super(
      "workshop-answers-unreadable",
      "precondition",
      `the client's answers in ${file} cannot be read: ${why}`,
      "restore the file from a copy, or move it away to start again; it is never written over while it cannot be read",
    );
  }
}

export class ClientFolderError extends SnagenticError {
  constructor(folder: string) {
    super(
      "client-folder-in-git",
      "precondition",
      `${folder} is inside a git repository: a client's answers must never be committed (ASR-08)`,
      "name a folder outside any repository with snagentic settings save --data <folder>",
    );
  }
}

export class WorkshopOpenError extends SnagenticError {
  constructor(client: string, open: number) {
    super(
      "workshop-open",
      "findings",
      `${open} point(s) of ${client}'s workshop are still open: nothing was written`,
      "run snagentic workshop show <pack> <client> to see them; --accept-defaults takes the defaults nobody answered",
    );
  }
}
