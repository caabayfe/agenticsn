import { SnagenticError } from "../../../kernel/errors";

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
