// What a person picks to install, by process (ADR-0080): kept with the answers of the install.
export interface Picks {
  // The processes ticked, by their group's key.
  readonly processes: readonly string[];
  // Modules left out by name; what needs one of them stays out with it.
  readonly without: readonly string[];
  // The processes kept to what the ticked ones need: their modules that would bring another
  // process along stay out.
  readonly only: readonly string[];
  // The process whose modules are listed.
  readonly open: string | null;
}

export const NO_PICKS: Picks = { processes: [], without: [], only: [], open: null };
