import { SnagenticError } from "../../kernel/errors";

// activate_flows refused one or more records: they stay inactive drafts on the instance.
export class FlowPublishFailedError extends SnagenticError {
  constructor(failures: readonly { readonly name: string; readonly message: string }[]) {
    super(
      "flow-publish-failed",
      "remote",
      `the instance did not publish ${failures.map((f) => `${f.name} (${f.message})`).join("; ")}`,
      "these flows are loaded as inactive drafts: fix the cause, then plan and push again; the next plan records what reached the instance",
    );
  }
}

// fluent/load answered with an error (HTTP 400, such as "Found <file>.xml with invalid scope."):
// an answer, not a lost request, so the push reads back what it wrote (ADR-0050, A3).
export class FluentLoadRefusedError extends SnagenticError {
  constructor(message: string) {
    super(
      "fluent-load-refused",
      "remote",
      `the instance refused the load: ${message}`,
      "the push read back each unit: what the load did not write is released, what it wrote stays pending; fix the cause, then plan again",
    );
  }
}
