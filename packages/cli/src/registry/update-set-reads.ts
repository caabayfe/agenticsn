import { connect } from "./connect";
import type { UseCaseContext } from "./use-case";

// What every command that only reads update sets is.
export const UPDATE_SET_READ = {
  group: "update-sets",
  flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
  mcp: false,
} as const;

// The instance's name and what reading its update sets needs.
export async function updateSetReads(
  context: UseCaseContext,
  instance: string,
  signal: AbortSignal,
) {
  const { name, pager, reader } = await connect(context, instance, signal);
  return { name, deps: { pager, statistics: reader, now: context.clock } };
}
