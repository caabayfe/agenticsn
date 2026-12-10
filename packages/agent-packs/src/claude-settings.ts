// Claude Code's project settings for a workspace (ADR-0011): hooks that run snagentic's
// checks around edits (layer 1) and permission rules that keep the agent on snagentic's paths
// (layer 2). Merged into .claude/settings.json by agent install.

const hook = (event: string) => [{ type: "command", command: `snagentic hook claude ${event}` }];
const EDITS = "Edit|Write|MultiEdit|NotebookEdit";
const PROTECTED = [
  ".snagentic/**",
  // The mirror is the instance as last pulled, and the ledgers record what it held: pull,
  // adopt and push write them (ADR-0031, ADR-0033).
  "instances/*/metadata/**",
  "instances/*/pull/**",
  "source/*/snagentic.ledger.yaml",
  "instances/*/instance.yaml",
  "snagentic.yaml",
  "waivers.yaml",
  ".claude/settings.json",
  ".claude/settings.local.json",
  ".github/hooks/**",
  ".mcp.json",
  ".vscode/mcp.json",
  ".codex/config.toml",
];

export const CLAUDE_SETTINGS = {
  hooks: {
    PreToolUse: [
      { matcher: EDITS, hooks: hook("pre-edit") },
      // Copilot CLI reads these hooks but not the permission rules below, so the shell
      // rules are enforced here as well.
      { matcher: "Bash", hooks: hook("pre-shell") },
    ],
    PostToolUse: [{ matcher: EDITS, hooks: hook("post-edit") }],
    Stop: [{ hooks: hook("stop") }],
  },
  permissions: {
    deny: [
      // The instance is reached only through snagentic, never directly.
      "Bash(curl:*)",
      "Bash(wget:*)",
      "WebFetch(domain:service-now.com)",
      // Git hooks run validate; skipping them skips the checks.
      "Bash(git commit --no-verify:*)",
      "Bash(git push --no-verify:*)",
      // Logging in is how a person trusts an instance's url and kind (ADR-0020).
      "Bash(snagentic auth:*)",
      // The binary an agent runs changes only when a person upgrades it (ADR-0023).
      "Bash(snagentic upgrade:*)",
      // The one write to test and production, with an installer credential an agent never
      // holds, is run by a person or a pipeline (ADR-0038 section 5).
      "Bash(snagentic accelerator install-platform:*)",
      // Stored credentials are read only by snagentic, never shown to an agent (ADR-0020).
      "Bash(security find-generic-password:*)",
      "Bash(security find-internet-password:*)",
      "Bash(security dump-keychain:*)",
      "Bash(secret-tool lookup:*)",
      "Bash(cmdkey:*)",
      // The keychain items snagentic reads, the secrets and this clone's identity, are set by a
      // person with snagentic auth (ADR-0020, ADR-0054).
      "Bash(security add-generic-password:*)",
      "Bash(security delete-generic-password:*)",
      "Bash(secret-tool store:*)",
      "Bash(secret-tool clear:*)",
      // Claude Code applies Edit rules to every file-writing tool; Write rules are ignored.
      ...PROTECTED.map((path) => `Edit(${path})`),
    ],
    // A person confirms every operation that writes to an instance or can't be undone: the
    // registry flags them destructive or development-only, and a test keeps this list in step
    // (spec 012, B-11). Instance text can steer an agent; these prompts are where it stops.
    ask: [
      "mcp__snagentic__push",
      "mcp__snagentic-develop__push",
      "Bash(snagentic push:*)",
      "mcp__snagentic__adopt",
      "mcp__snagentic-develop__adopt",
      "Bash(snagentic adopt:*)",
      "Bash(snagentic take-over:*)",
      "mcp__snagentic__plugin_activate",
      "mcp__snagentic-develop__plugin_activate",
      "Bash(snagentic plugins activate:*)",
      "Bash(snagentic apps install:*)",
      "Bash(snagentic accelerator install:*)",
      "Bash(snagentic accelerator load:*)",
      "Bash(snagentic instance remove:*)",
    ],
  },
} as const;

// Shell commands the pre-shell hook refuses: the same intent as the deny rules above, for
// hosts that run hooks but ignore Claude's permissions. Guidance, not a boundary (ADR-0011):
// the push gate and CI still hold if a command slips through.
const INSTANCE = "reach ServiceNow only through snagentic, which enforces the instance kind";
const GIT_HOOKS = "git hooks run validate; skipping them skips the checks";
const CREDENTIALS = "credentials and the instance they are for are set by a person (ADR-0020)";
const INSTALLER =
  "the one write to test and production is run by a person or a pipeline with the installer credential (ADR-0038 section 5)";
const UPGRADE = "the binary an agent runs changes only when a person upgrades it (ADR-0023)";
const SECRETS = "stored credentials are read only by snagentic, never shown to an agent (ADR-0020)";
const KEYCHAIN =
  "the keychain items snagentic reads, secrets and this clone's identity, are set by a person with snagentic auth (ADR-0020, ADR-0054)";
const RUNTIME =
  "these variables make the snagentic binary run other code, or stop checking certificates, with the credentials it holds";
const NETWORK =
  "these variables send instance traffic through another host or trust other certificates; a person sets them in their own environment (docs/guides/network.md)";
export const SHELL_DENY: readonly { readonly pattern: RegExp; readonly reason: string }[] = [
  { pattern: /(?:^|[\s;&|(`])(?:curl|wget)(?=\s|$)/, reason: INSTANCE },
  { pattern: /service-now\.com/i, reason: INSTANCE },
  { pattern: /--no-verify\b|core\.hooksPath/, reason: GIT_HOOKS },
  { pattern: /\bcommit\b[^;&|]*\s-[a-zA-Z]*n[a-zA-Z]*(?=\s|$)/, reason: GIT_HOOKS },
  { pattern: /\bsnagentic\s+auth\b/, reason: CREDENTIALS },
  // The username too: it chooses whose secret is used (ADR-0054).
  { pattern: /\bSNAGENTIC_\w+_(?:PASSWORD|USERNAME|URL|KIND)\s*=/, reason: CREDENTIALS },
  { pattern: /\bsnagentic\s+upgrade\b/, reason: UPGRADE },
  { pattern: /\bsnagentic\s+accelerator\s+install-platform\b/, reason: INSTALLER },
  {
    pattern:
      /\bsecurity\s+(?:find-(?:generic|internet)-password|dump-keychain)\b|\bsecret-tool\s+lookup\b|\bcmdkey\b/,
    reason: SECRETS,
  },
  {
    pattern: /\bsecurity\s+(?:add|delete)-generic-password\b|\bsecret-tool\s+(?:store|clear)\b/,
    reason: KEYCHAIN,
  },
  {
    pattern: /\b(?:BUN_BE_BUN|BUN_OPTIONS|NODE_OPTIONS|NODE_TLS_REJECT_UNAUTHORIZED)\s*=/,
    reason: RUNTIME,
  },
  // Kept in step with doctor's network check by a test; the proxy names are read in either case.
  { pattern: /\b(?:HTTPS?_PROXY|ALL_PROXY|NO_PROXY)\s*=/i, reason: NETWORK },
  {
    pattern: /\b(?:NODE_EXTRA_CA_CERTS|NODE_USE_SYSTEM_CA|SSL_CERT_FILE|SSL_CERT_DIR)\s*=/,
    reason: NETWORK,
  },
];
