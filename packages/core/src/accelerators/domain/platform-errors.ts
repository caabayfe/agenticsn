import { SnagenticError } from "../../kernel/errors";

// What refuses the install of a test or production instance (ADR-0038 section 5, ADR-0066
// decision 6).

export class PlatformInstallOnDevelopmentError extends SnagenticError {
  constructor(instance: string) {
    super(
      "platform-install-on-development",
      "usage",
      `${instance} is a development instance: install-platform is for test and production only`,
      `use snagentic accelerator install <pack> ${instance}: on development the whole plan runs`,
    );
  }
}

export class ParityRecordMissingError extends SnagenticError {
  constructor(pack: string, version: string, from: string) {
    super(
      "parity-record-missing",
      "precondition",
      `no completed install of ${pack} ${version} with this selection is recorded for ${from}`,
      `install ${pack} ${version} on ${from} with snagentic accelerator install, to the end and with the same --profile or --modules, commit, then plan this install again`,
    );
  }
}

export class ParitySourceNotDevelopmentError extends SnagenticError {
  constructor(from: string) {
    super(
      "parity-source-not-development",
      "usage",
      `${from} is not a development instance: test and production repeat only a development install`,
      "name the development instance the pack was installed on with --from",
    );
  }
}

export class InstallerCredentialRequiredError extends SnagenticError {
  constructor(instance: string, variables: readonly string[]) {
    super(
      "installer-credential-required",
      "precondition",
      `installing on ${instance} needs the installer's credential, supplied for this run only`,
      `pass --installer <username> and type the password when asked, or set ${variables.join(" and ")} in the pipeline; it is never stored`,
    );
  }
}

export class PlatformWriteRefusedError extends SnagenticError {
  constructor(what: string) {
    super(
      "platform-write-refused",
      "not-permitted",
      `refused on a test or production instance: ${what}`,
      "test and production get only components and platform actions (ADR-0038 section 5, ADR-0066 decision 6); this is a bug in snagentic, please report it",
    );
  }
}

export class ActionNotAtParityError extends SnagenticError {
  constructor(action: string, expected: string, actual: string) {
    super(
      "action-not-at-parity",
      "precondition",
      `${action}: development ran script ${expected}, this instance holds ${actual}`,
      "promote the module's update set that holds the job, as development has it, then run the install again",
    );
  }
}
