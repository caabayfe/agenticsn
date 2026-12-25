// The install panel (ADR-0077): one panel over the page, from the button that opens it to the
// result. Each stage holds what the next one needs, so the panel is never in two at once.
import type { Answers } from "./answers";
import type { Choice, InstallInput, Plan, Status } from "./api";

interface Chosen {
  // The modules the person asked for; what they depend on is status' to add.
  readonly chosen: readonly string[];
}

interface Asked extends Chosen {
  readonly status: Status;
  readonly answers: Answers;
}

export type Panel =
  // Choosing by process (ADR-0080): nothing is asked for yet, so `chosen` is empty.
  | ({
      readonly kind: "pick";
      readonly answers: Answers;
      // What the last answer said the picks come to; null until the first.
      readonly choice: Choice | null;
      // Something was picked while the console was asked: it is asked again.
      readonly again: boolean;
    } & Chosen)
  // Asking `accelerator status` what the install needs. The answers given so far are kept.
  | ({ readonly kind: "asking"; readonly answers: Answers } & Chosen)
  // What it still needs from the person.
  | ({ readonly kind: "needs" } & Asked)
  // Being planned from the instance as it is now, or the check that failed, to run again.
  | ({ readonly kind: "planning"; readonly input: InstallInput } & Asked)
  // `text` is the output as the terminal prints it: the panel shows all of it, folded.
  | ({
      readonly kind: "plan";
      readonly input: InstallInput;
      readonly plan: Plan;
      readonly text: string;
      // Whether it rests between modules: the plan's own, until the person changes it (ADR-0079).
      readonly pace: Plan["pace"];
    } & Asked)
  // Installing, or an install whose run was lost: it continues by running it again (ADR-0038).
  | ({ readonly kind: "running"; readonly input: InstallInput } & Chosen)
  | ({
      readonly kind: "result";
      readonly input: InstallInput;
      readonly result: Plan;
      readonly text: string;
    } & Chosen);
