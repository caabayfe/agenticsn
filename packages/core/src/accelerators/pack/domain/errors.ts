import { SnagenticError } from "../../../kernel/errors";

export class PackNotFoundError extends SnagenticError {
  constructor(pack: string, known: readonly string[]) {
    super(
      "pack-not-found",
      "usage",
      `no accelerator pack ${pack}`,
      known.length === 0
        ? "this snagentic ships no accelerator packs"
        : `run snagentic accelerator list; known packs: ${known.join(", ")}`,
    );
  }
}

export class ModuleNotFoundError extends SnagenticError {
  constructor(pack: string, module: string, known: readonly string[]) {
    super(
      "module-not-found",
      "usage",
      `accelerator pack ${pack} has no module ${module}`,
      `its modules: ${known.join(", ")}`,
    );
  }
}

// What to do about a pack that is not valid, wherever it is reported.
export const INVALID_PACK_HINT =
  "fix the pack where it lives (its pack path, or report it if snagentic ships it), then run the command again";

export class InvalidPackError extends SnagenticError {
  constructor(pack: string, problems: readonly string[]) {
    super(
      "invalid-pack",
      "precondition",
      `accelerator pack ${pack} is not valid: ${problems.join("; ")}`,
      INVALID_PACK_HINT,
    );
  }
}
