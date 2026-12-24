import { SnagenticError } from "../../kernel/errors";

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

export class TrackedDataError extends SnagenticError {
  constructor(directory: string) {
    super(
      "tracked-data",
      "precondition",
      `${directory} is tracked by git: customer data must never be committed (ASR-08)`,
      "move the data files outside the workspace, or under a path .gitignore excludes, and remove them from git",
    );
  }
}

export class TemplatesInvalidError extends SnagenticError {
  constructor(pack: string, problems: number) {
    super(
      "templates-invalid",
      "findings",
      `${problems} problem(s) in ${pack}'s data templates: nothing was loaded`,
      `run snagentic accelerator validate-data ${pack} with the same --data <dir> or --demo to see them, fix the templates, then load again`,
    );
  }
}

export class LoadConfirmationRequiredError extends SnagenticError {
  constructor() {
    super(
      "load-confirmation-required",
      "usage",
      "accelerator load writes records to the instance and needs explicit confirmation",
      "check the templates with accelerator validate-data, then load with --confirm",
    );
  }
}

export class DataSourceRequiredError extends SnagenticError {
  constructor() {
    super(
      "data-source-required",
      "usage",
      "name the data to use: a directory of templates, or the pack's demo data",
      "pass --data <directory> (customer data, outside git) or --demo (the pack's fictional data), not both",
    );
  }
}

export class InstallPlanChangedError extends SnagenticError {
  constructor(confirmed: string, current: string) {
    super(
      "install-plan-changed",
      "precondition",
      `the install plan is now ${current}, not the approved ${confirmed}: the pack or the instance changed since it was planned`,
      "read the new plan (written in accelerators/installs/), get it approved, then confirm its id",
    );
  }
}

// --sync belongs to the plan (ADR-0071): a confirmed run must find the plan that was approved.
export class InstallSyncConfirmedError extends SnagenticError {
  constructor() {
    super(
      "install-sync-confirmed",
      "usage",
      "--sync cannot go with --confirm: the approved plan holds the mirror it was made from, and a pull would make it another plan",
      "run the install with --sync and without --confirm to plan again, then confirm the new plan's id",
    );
  }
}

// A resume runs the plan the admin approved: a pack that changed since makes it another plan.
export class InstallResumeChangedError extends SnagenticError {
  constructor(changes: readonly string[]) {
    super(
      "install-resume-changed",
      "precondition",
      `the stopped install cannot resume: since its plan was approved, ${changes.join("; ")}`,
      "the pack changed since the plan was approved: run accelerator install again without --confirm to get a new plan, get it approved, then confirm its id",
    );
  }
}

// A journal an older version wrote does not say which pack it approved, so a resume cannot
// check it still runs the approved plan.
export class InstallResumeUnknownError extends SnagenticError {
  constructor(planId: string) {
    super(
      "install-resume-unknown",
      "precondition",
      `the stopped install ${planId} was journaled by an older snagentic, which did not record the approved pack: it cannot resume safely`,
      "run accelerator install again without --confirm to get a new plan, get it approved, then confirm its id: modules the instance already holds as built are skipped",
    );
  }
}

export class InstallBlockedError extends SnagenticError {
  constructor(problems: readonly string[]) {
    super(
      "install-blocked",
      "precondition",
      `the install plan has blocking problems: ${problems.join("; ")}`,
      "fix them on the instance or in the pack, then plan the install again",
    );
  }
}

// A step of a running install stopped: the run records it and writes the report (ADR-0038).
// Caught by the run, never shown on its own.
export class InstallStepStoppedError extends SnagenticError {
  constructor(step: string, detail: string) {
    super(
      "install-step-stopped",
      "precondition",
      `${step}: ${detail}`,
      "fix what the step reports, then run the same command to resume",
    );
  }
}

// The data cannot go into a domain: the instance separates data by domain and --domain names
// none of its domains, or it does not and --domain was given (spec 011, section 15).
export class DataDomainError extends SnagenticError {
  constructor(problem: string) {
    super(
      "data-domain",
      "precondition",
      problem,
      "name one of the instance's domains with --domain, or leave it out where the instance has none; pull first if the mirror lists no domains file",
    );
  }
}

// A module requires a module of another pack that no install report on the instance shows: the
// install never installs another pack's modules, so it names the install that does (ADR-0068).
export class RequiredModulesMissingError extends SnagenticError {
  constructor(
    instance: string,
    missing: readonly {
      readonly module: string;
      readonly pack: string;
      readonly requires: string;
      readonly why: string;
    }[],
  ) {
    const packs = [...new Set(missing.map((m) => m.pack))];
    super(
      "required-module-missing",
      "precondition",
      `${missing
        .map((m) => `module ${m.module} requires ${m.pack} ${m.requires} (${m.why})`)
        .join(
          "; ",
        )}, which no install report on ${instance} shows installed: the install never installs another pack's modules`,
      packs
        .map((pack) => {
          const modules = [
            ...new Set(missing.filter((m) => m.pack === pack).map((m) => m.requires)),
          ];
          return `snagentic accelerator install ${pack} ${instance}${modules.map((m) => ` --modules ${m}`).join("")}`;
        })
        .join("; then "),
    );
  }
}
