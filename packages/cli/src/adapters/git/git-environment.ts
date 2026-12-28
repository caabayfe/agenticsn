import { childEnvironment } from "../child-environment";

type Environment = Readonly<Record<string, string | undefined>>;

// The environment of every git snagentic starts: no prompt (no terminal, no credential helper
// dialogs), and never git's file watcher. A git waiting for a watcher that stopped answering
// waits for ever, and a workspace, a person's own settings or another tool may have turned it on.
// The setting goes after those the caller passes the same way (GIT_CONFIG_COUNT), so it wins.
export function gitEnvironment(
  extra: Environment = {},
  parent: Environment = process.env,
): Record<string, string> {
  const inherited = childEnvironment(extra, parent);
  const count = Number.parseInt(inherited["GIT_CONFIG_COUNT"] ?? "0", 10) || 0;
  return {
    GIT_TERMINAL_PROMPT: "0",
    ...inherited,
    [`GIT_CONFIG_KEY_${count}`]: "core.fsmonitor",
    [`GIT_CONFIG_VALUE_${count}`]: "false",
    GIT_CONFIG_COUNT: String(count + 1),
  };
}
