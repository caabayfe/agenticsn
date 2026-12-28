import { SnagenticError } from "../../../kernel/errors";

export class PackNotAddableError extends SnagenticError {
  constructor(pack: string, problems: readonly string[]) {
    super(
      "pack-not-addable",
      "precondition",
      `cannot add ${pack}: ${problems.join("; ")}`,
      `run snagentic accelerator check ${pack} with your instance, do what it says, then add again`,
    );
  }
}

// What was last read from the instance is not in the workspace yet.
export class MirrorNotMergedError extends SnagenticError {
  constructor(pack: string, instance: string) {
    super(
      "not-merged",
      "precondition",
      `cannot add ${pack}: integrate ${instance} first: the latest pull is not merged`,
      `run snagentic integrate ${instance}, then add again`,
    );
  }
}
