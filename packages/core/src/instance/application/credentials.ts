import type { InstanceReader } from "../../connection/index";
import { InvalidInputError } from "../../kernel/errors";
import { CredentialsMissingError, ProfileNotTrustedError } from "../domain/errors";
import { credentialVariables, type InstanceProfile, secretName } from "../domain/profile";
import { trustProblems, untrustedHint } from "../domain/trust";
import type { CredentialStore } from "../ports";
import { verifyCredentialMatchesKind, verifySessionIdentity } from "./verify-access";

// ADR-0020: logging in is how a person trusts a profile's url and kind. The reader uses the
// typed secret; nothing is stored unless the instance accepts it and it matches the kind.
export async function login(
  profile: InstanceProfile,
  secret: string,
  store: CredentialStore,
  reader: InstanceReader,
  signal: AbortSignal,
): Promise<void> {
  if (secret === "") {
    throw new InvalidInputError(`the ${secretName(profile)} must not be empty`);
  }
  // The role check comes first: a test or production instance is asked nothing else until the
  // credential has proved to be read-only (ADR-0012 layer 4).
  await verifyCredentialMatchesKind(profile, reader, signal);
  await verifySessionIdentity(profile, reader, signal);
  await store.write(profile, secret);
}

export async function logout(profile: InstanceProfile, store: CredentialStore): Promise<boolean> {
  return store.remove(profile);
}

export async function resolveSecret(
  profile: InstanceProfile,
  store: CredentialStore,
): Promise<string> {
  return (await resolveAccess(profile, store)).secret;
}

// The trusted secret: released only while the profile still matches what a person confirmed
// when storing it (ADR-0020).
export async function resolveAccess(
  profile: InstanceProfile,
  store: CredentialStore,
): Promise<{ readonly secret: string }> {
  const credential = await store.read(profile);
  if (credential === null || credential.secret === "") {
    throw new CredentialsMissingError(profile.name, credentialVariables(profile));
  }
  const problems = trustProblems(profile, credential.trusted);
  if (problems.length > 0) {
    throw new ProfileNotTrustedError(
      profile.name,
      problems,
      untrustedHint(profile, credential.source),
    );
  }
  return { secret: credential.secret };
}

// Whether a trusted secret is stored for the profile, without releasing it: what a person is
// told before they start a command that needs one (ADR-0071).
export async function hasAccess(
  profile: InstanceProfile,
  store: CredentialStore,
): Promise<boolean> {
  try {
    await resolveAccess(profile, store);
    return true;
  } catch (error) {
    if (error instanceof CredentialsMissingError || error instanceof ProfileNotTrustedError) {
      return false;
    }
    throw error;
  }
}
