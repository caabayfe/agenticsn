import { SnagenticError } from "../../../kernel/errors";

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
