import type { ApprovedRemovals } from "@snagentic/core";

// What an install tells the use cases it runs as its steps; never a CLI or MCP input.
export interface InstallHints {
  // Records to read again, whatever the ledger says.
  readonly recheckUnits?: readonly string[];
  // What the approved plan does with the records its version no longer has: the step touches no
  // other (ADR-0095). Absent for plan-push and push, whose own plan the user approves.
  readonly approvedRemovals?: ApprovedRemovals;
  // Files the version dropped, which the add takes out of the workspace.
  readonly droppedFiles?: readonly string[];
}
