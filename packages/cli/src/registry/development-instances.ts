import { listInstances } from "@snagentic/core";
import { z } from "zod";
import type { UseCase, UseCaseContext } from "./use-case";
import { workspaceRoot } from "./workspace-root";

// The development instances of the workspace an interface serves; none outside one.
export async function developmentInstances(context: UseCaseContext): Promise<string[]> {
  try {
    const profiles = await listInstances(await workspaceRoot(context), context.profiles);
    return profiles
      .filter((profile) => profile.kind === "development")
      .map((profile) => profile.name);
  } catch {
    return [];
  }
}

// ADR-0012 layer 3: an interface that lists what it offers (MCP tools, the console) offers a use
// case that changes an instance only when the workspace has a development instance, and lets it
// name only those. For other kinds it is absent: null.
export function inputFor(
  useCase: UseCase,
  developmentInstances: readonly string[],
): z.ZodObject | null {
  if (!useCase.flags.requiresDevelopmentInstance) {
    return useCase.input;
  }
  const [first, ...rest] = developmentInstances;
  return first === undefined ? null : useCase.input.extend({ instance: z.enum([first, ...rest]) });
}
