import type { Linter as LinterType } from "eslint";
import { Linter } from "eslint/universal";
import { SCRIPT_RULES } from "../src/index";

type Record_ = Record<string, string | readonly string[]>;

// Lints a script with one rule, as validate does, and returns what it reported.
export function lintMessages(
  ruleId: string,
  source: string,
  record: Record_ = {},
): LinterType.LintMessage[] {
  const rule = SCRIPT_RULES[ruleId];
  if (rule === undefined) {
    throw new Error(`no rule ${ruleId}`);
  }
  const messages = new Linter({ configType: "flat" }).verify(source, [
    {
      plugins: { sn: { rules: { [ruleId]: rule } } },
      rules: { [`sn/${ruleId}`]: "error" },
      languageOptions: { ecmaVersion: "latest", sourceType: "script" },
      settings: { servicenow: record },
    },
  ]);
  const fatal = messages.find((m) => m.fatal === true);
  if (fatal !== undefined) {
    throw new Error(`sample does not parse: ${fatal.message}`);
  }
  return messages;
}

// The lines a rule reported.
export function lint(ruleId: string, source: string, record: Record_ = {}): number[] {
  return lintMessages(ruleId, source, record).map((m) => m.line);
}
