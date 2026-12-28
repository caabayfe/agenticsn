// The install panel (ADR-0077): one panel over the page, from the button that opens it to the
// result. Each stage holds what the next one needs, so the panel is never in two at once.
import type { Answers } from "./answers";
import type { Choice, InstallInput, Plan } from "./api";

export interface Asks extends Choice {
  // Modules named that the accelerator does not have.
  readonly unknown: readonly string[];
}

interface Chosen {
  // The modules the person asked for; what they depend on is status' to add.
  readonly chosen: readonly string[];
}

// What the form said (ADR-0082), and the modules it comes to with what they depend on.
interface Form {
  readonly answers: Answers;
  readonly selected: readonly string[];
}

interface Asked extends Chosen, Form {}

export type Panel =
  // The one form of an install (ADR-0082): by process (ADR-0080), where nothing is asked for yet
  // and `chosen` is empty, or for the modules the person named.
  | ({
      readonly kind: "form";
      readonly answers: Answers;
      // What the last answer said it comes to and still needs; null until the first.
      readonly asks: Asks | null;
      // Something was picked while the console was asked: it is asked again.
      readonly again: boolean;
      // Just opened: with nothing to ask of modules the person named, it goes on to the plan.
      readonly first: boolean;
    } & Chosen)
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
  | ({ readonly kind: "running"; readonly input: InstallInput; readonly form?: Form } & Chosen)
  | ({
      readonly kind: "result";
      readonly input: InstallInput;
      readonly result: Plan;
      readonly text: string;
    } & Chosen);
