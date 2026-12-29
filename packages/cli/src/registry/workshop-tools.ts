import type { ClientFolders } from "@snagentic/core";

// What the workshop commands need of the computer (ADR-0091).
export interface WorkshopTools {
  // The clients' answers, outside every workspace.
  readonly clients: ClientFolders;
  // The cells of a text copied from a spreadsheet, line by line.
  readonly copiedCells: (text: string) => readonly (readonly string[])[];
}
