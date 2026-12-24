// What a person picks to install, by process (ADR-0080): kept with the answers of the install. What
// it comes to is `accelerator status`' to say (ADR-0084).
export interface Picks {
  // The processes ticked, by id.
  readonly processes: readonly string[];
  // Modules left out by name; what needs one of them stays out with it.
  readonly without: readonly string[];
  // The process whose modules are listed.
  readonly open: string | null;
}

export const NO_PICKS: Picks = { processes: [], without: [], open: null };
