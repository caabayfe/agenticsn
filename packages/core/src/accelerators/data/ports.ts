import type { Template } from "./domain/templates";

// A data directory's templates, one CSV per entity (ADR-0026, item 3). Customer data: read to
// validate and load, never written or copied.
export interface DataTemplates {
  // Whether git tracks any file in the directory: customer data must not be committed.
  tracked(directory: string): Promise<boolean>;
  // A template, parsed; null when the file is missing.
  read(directory: string, file: string): Promise<Template | null>;
  // A template's text, parsed (the pack's own demo set).
  parse(text: string): Template;
}

export type ImportStatus = "inserted" | "updated" | "ignored" | "skipped" | "error";

// The Import Set API on a development instance (spike S-B): one request per row, transformed
// synchronously. Never retried: a row whose outcome is unknown fails, and the load stops.
export interface ImportSetWriter {
  post(
    table: string,
    row: Readonly<Record<string, string>>,
    signal: AbortSignal,
  ): Promise<{
    readonly status: ImportStatus;
    readonly sysId: string;
    // The transform's message for a row it skipped or failed, when the platform gives one.
    readonly message?: string;
  }>;
}
