import type { ClientFolders, Workbooks } from "@snagentic/core";

// What the workshop commands need of the computer (ADR-0091).
export interface WorkshopTools {
  // The clients' answers, outside every workspace.
  readonly clients: ClientFolders;
  // The cells of a text copied from a spreadsheet, line by line.
  readonly copiedCells: (text: string) => readonly (readonly string[])[];
  // Excel workbooks of a client's lists, and the files they are in (ADR-0092).
  readonly workbooks: Workbooks;
  readonly binary: {
    // Null where there is no such file.
    read(path: string): Promise<Uint8Array | null>;
    // A new file: one that is there is never written over.
    create(path: string, content: Uint8Array): Promise<"created" | "exists">;
  };
}
