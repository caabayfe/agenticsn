import { type InstanceProfile, instanceVariable } from "@snagentic/core";
import type {
  InstallerCredential,
  InstallerCredentialSource,
} from "../../registry/connection-ports";
import type { SecretReader } from "../../registry/use-case";

// The installer credential of a test or production install (ADR-0038 section 5), for one run:
// the username from --installer or SNAGENTIC_<NAME>_INSTALLER_USERNAME, the password from
// SNAGENTIC_<NAME>_INSTALLER_PASSWORD or typed at the terminal. Held in memory, never stored.
export class RunInstallerCredentials implements InstallerCredentialSource {
  constructor(
    private readonly environment: Readonly<Record<string, string | undefined>>,
    private readonly secrets: SecretReader,
  ) {}

  variables(profile: InstanceProfile): readonly string[] {
    return [
      instanceVariable(profile, "INSTALLER_USERNAME"),
      instanceVariable(profile, "INSTALLER_PASSWORD"),
    ];
  }

  async read(
    profile: InstanceProfile,
    username: string | undefined,
  ): Promise<InstallerCredential | null> {
    const [userVariable = "", passwordVariable = ""] = this.variables(profile);
    const user = (username ?? this.environment[userVariable] ?? "").trim();
    if (user === "") return null;
    const fromEnvironment = this.environment[passwordVariable] ?? "";
    const password =
      fromEnvironment !== ""
        ? fromEnvironment
        : await this.secrets.read(
            `password of ${user} on ${profile.name} (used once, not stored): `,
          );
    return password === "" ? null : { username: user, password };
  }
}
