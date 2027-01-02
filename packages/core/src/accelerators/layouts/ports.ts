import type { ListFact, ListState } from "./domain/ensure";
import type { FormFieldFact, SectionState } from "./domain/ensure-form";

// The layouts and forms the modules add to, read live.
export interface LayoutReader {
  // The related-list layouts the facts name, one per fact in order (ADR-0042).
  layouts(facts: readonly ListFact[], signal: AbortSignal): Promise<readonly ListState[]>;
  // The form sections the facts name, one per fact in order (ADR-0042 form_field).
  sections(facts: readonly FormFieldFact[], signal: AbortSignal): Promise<readonly SectionState[]>;
}
