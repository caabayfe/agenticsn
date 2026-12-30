import type { RecordsQuery } from "./domain/compare-rows";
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
// synchronously. Never retried: a row whose outcome is unknown fails.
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

// The records of the instance that a client's rows name (ADR-0092), each with the fields asked for
// and its sys_id. A name that would mean something else in a query is not asked for.
export interface InstanceRecords {
  find(
    query: RecordsQuery,
    signal: AbortSignal,
  ): Promise<readonly Readonly<Record<string, string>>[]>;
}
