import { describe, expect, it } from "bun:test";
import { gitEnvironment } from "../../../src/adapters/git/git-environment";

describe("the environment of the git snagentic starts", () => {
  it("never prompts and never waits for git's file watcher", () => {
    expect(gitEnvironment({}, { PATH: "/bin" })).toEqual({
      PATH: "/bin",
      GIT_TERMINAL_PROMPT: "0",
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.fsmonitor",
      GIT_CONFIG_VALUE_0: "false",
    });
  });

  it("carries no instance credential", () => {
    const parent = { PATH: "/bin", SNAGENTIC_PDI_PASSWORD: "x" };
    expect(Object.keys(gitEnvironment({}, parent))).not.toContain("SNAGENTIC_PDI_PASSWORD");
  });

  it("keeps the settings passed the same way, and goes after them", () => {
    const env = gitEnvironment(
      { GIT_INDEX_FILE: "index" },
      { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.fsmonitor", GIT_CONFIG_VALUE_0: "true" },
    );
    expect(env).toMatchObject({
      GIT_INDEX_FILE: "index",
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_VALUE_0: "true",
      GIT_CONFIG_KEY_1: "core.fsmonitor",
      GIT_CONFIG_VALUE_1: "false",
    });
  });
});
