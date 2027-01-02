import type { ListFact, ListState } from "./domain/ensure";
import type { ColumnList } from "./domain/ensure-column";
import type { FormFieldFact, SectionState } from "./domain/ensure-form";

// A table's list, by the view it shows it in.
export interface ListTarget {
  readonly table: string;
  readonly view: string;
}

// The layouts and forms the modules add to, read live.
export interface LayoutReader {
  // The related-list layouts the facts name, one per fact in order (ADR-0042).
  layouts(facts: readonly ListFact[], signal: AbortSignal): Promise<readonly ListState[]>;
  // The form sections the facts name, one per fact in order (ADR-0042 form_field).
  sections(facts: readonly FormFieldFact[], signal: AbortSignal): Promise<readonly SectionState[]>;
  // A table's own list for a view, one per target in order (ADR-0042 list_column).
  columnLists(targets: readonly ListTarget[], signal: AbortSignal): Promise<readonly ColumnList[]>;
}
