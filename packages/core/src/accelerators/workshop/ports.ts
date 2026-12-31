import type { SheetCells, SheetToWrite } from "./domain/sheets";

// The folder a person keeps their clients' answers in, one folder for each client (ADR-0091). It is
// theirs, outside every workspace and every git repository.
export interface ClientFolders {
  // The clients with a workshop of the pack, sorted.
  clients(folder: string, pack: string): Promise<readonly string[]>;
  // Where a client's answers are kept.
  file(folder: string, pack: string, client: string): string;
  // The kept document; null when there is none. A file that is not JSON gives undefined.
  read(folder: string, pack: string, client: string): Promise<unknown>;
  write(folder: string, pack: string, client: string, document: unknown): Promise<void>;
  // Makes a new folder of that name for the client with these files, and gives its path. It
  // refuses one that exists: somebody may have corrected a file there.
  make(
    folder: string,
    client: string,
    name: string,
    files: ReadonlyMap<string, string>,
  ): Promise<string>;
  // The folders beside a client's answers.
  folders(
    folder: string,
    client: string,
  ): Promise<readonly { readonly name: string; readonly path: string }[]>;
  isInsideGitRepository(folder: string): Promise<boolean>;
}

// Excel workbooks (ADR-0092, decision 8), in memory: what comes from a client is read as text.
export interface Workbooks {
  read(content: Uint8Array): readonly SheetCells[];
  write(sheets: readonly SheetToWrite[]): Uint8Array;
}
