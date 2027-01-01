import type { ApprovedDeletion } from "@snagentic/core";

// What an install tells the use cases it runs as its steps; never a CLI or MCP input.
export interface InstallHints {
  // Records to read again, whatever the ledger says.
  readonly recheckUnits?: readonly string[];
  // The deletions the approved plan lists: the step deletes no other (ADR-0095). Absent for
  // plan-push and push, whose own plan the user approves.
  readonly approvedDeletions?: readonly ApprovedDeletion[];
  // Files the version dropped, which the add takes out of the workspace.
  readonly droppedFiles?: readonly string[];
}
