import {
  activatePlugin,
  InstallerCredentialRequiredError,
  type InstanceProfile,
  installStoreApp,
  KeysetPager,
  type PlatformInstaller,
  verifyInstallerCredential,
} from "@snagentic/core";
import type { InstallerConnection } from "./connection-ports";
import { platformActions } from "./platform-actions";
import type { UseCaseContext } from "./use-case";

// The installer credential's side of a test or production install (ADR-0038 section 5, ADR-0066
// decision 6): wiring only. The credential is read for this run, checked to be a separate
// account, and held only by the connection it opens.

// Opens the installer connection with the credential supplied for this run, and checks it is
// not the read-only one before anything else is asked of the instance.
export async function openInstaller(
  context: UseCaseContext,
  profile: InstanceProfile,
  username: string | undefined,
  signal: AbortSignal,
): Promise<{ readonly connection: InstallerConnection; readonly username: string }> {
  const source = context.installerCredentials;
  const credential = await source.read(profile, username);
  if (credential === null) {
    throw new InstallerCredentialRequiredError(profile.name, source.variables(profile));
  }
  const factory = context.connections;
  if (factory.openInstaller === undefined) {
    throw new Error("this snagentic cannot open an installer connection");
  }
  const connection = factory.openInstaller(profile, credential);
  await verifyInstallerCredential(profile, credential.username, connection.reader, signal);
  return { connection, username: credential.username };
}

// The platform's installer and the platform actions over the installer connection.
export function platformInstaller(
  context: Pick<UseCaseContext, "clock" | "sleep">,
  instance: string,
  opened: { readonly connection: InstallerConnection; readonly username: string },
): PlatformInstaller {
  const { connection, username } = opened;
  const pager = new KeysetPager(connection.reader);
  const timing = { sleep: context.sleep, now: context.clock };
  const reader = {
    query: connection.reader.query.bind(connection.reader),
    stats: connection.reader.stats.bind(connection.reader),
    writer: connection.writer,
    api: connection.api,
  };
  return {
    async activatePlugin(id, signal) {
      const deps = { pager, activator: connection.plugins, ...timing };
      const out = await activatePlugin(deps, instance, id, signal);
      return { seconds: out.state === "activated" ? out.seconds : 0 };
    },
    async installApp(scope, version, signal) {
      const deps = { pager, installer: connection.apps, ...timing };
      const request = { version, demoData: false };
      const out = await installStoreApp(deps, instance, scope, request, signal);
      return { seconds: out.state === "installed" ? out.seconds : 0 };
    },
    progress: (progressId, signal) => connection.plugins.progress(progressId, signal),
    actions: platformActions(
      { pager, reader, profile: { auth: { username } } },
      { clock: context.clock, sleep: context.sleep },
    ),
  };
}
