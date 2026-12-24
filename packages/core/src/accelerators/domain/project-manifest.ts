// A Fluent project's package.json as snagentic and a pack both write it: the same but for the
// SDK version each declares. Pure.

const DECLARED_SDK = /("@servicenow\/sdk"\s*:\s*)"[^"]*"/;
const withoutSdk = (text: string) => text.replace(DECLARED_SDK, '$1""');

// Whether the SDK version a project declares is all that tells two package.json apart. The
// builds use snagentic's own SDK, so either copy will do; any other difference is a person's.
export function differsOnlyInSdk(ours: string, theirs: string): boolean {
  return withoutSdk(ours) === withoutSdk(theirs);
}
