import {
  boundedPlatformApi,
  boundedPlatformWriter,
  type InstanceApi,
  type InstanceProfile,
  type InstanceReader,
  type InstanceWriter,
  type PluginActivator,
  SnagenticError,
  type StoreAppInstaller,
} from "@snagentic/core";
import type { InstallerConnection, InstallerCredential } from "../../registry/connection-ports";
import { authorize, type RequestSender } from "./authorization";
import { CicdAppInstaller } from "./cicd-app-installer";
import { CicdPluginActivator } from "./cicd-plugin-activator";
import { ServiceNowClient } from "./servicenow-client";
import { TableApiWriter } from "./table-api-writer";

class InstallerConnectionRefusedError extends SnagenticError {
  constructor(reason: string) {
    super(
      "installer-connection-refused",
      "not-permitted",
      `the installer connection is not opened: ${reason}`,
      "the installer connection is only for accelerator install-platform on a test or production instance, with its own account (ADR-0038, section 5)",
    );
  }
}

// The installer credential's connection to a test or production instance (ADR-0038 section 5,
// ADR-0066 decision 6). Basic authentication with the credential supplied for the run, held in
// memory only. It exposes the platform's installer, reads, and writes and API calls bounded to
// the platform actions' own; the client it sends through stays private.
export class InstallerClient implements InstallerConnection {
  readonly reader: InstanceReader;
  readonly plugins: PluginActivator;
  readonly apps: StoreAppInstaller;
  readonly writer: InstanceWriter;
  readonly api: InstanceApi;

  constructor(
    profile: InstanceProfile,
    credential: InstallerCredential,
    scheduler: RequestSender,
    version: string,
  ) {
    if (profile.kind === "development") {
      throw new InstallerConnectionRefusedError(`${profile.name} is a development instance`);
    }
    const username = credential.username.trim();
    if (username === "" || credential.password === "") {
      throw new InstallerConnectionRefusedError("no installer credential was supplied");
    }
    if (username.toLowerCase() === profile.auth.username.trim().toLowerCase()) {
      throw new InstallerConnectionRefusedError(`${username} is the instance's read-only user`);
    }
    const installer = { ...profile, auth: { method: "basic" as const, username } };
    const client = new ServiceNowClient(
      installer,
      credential.password,
      scheduler,
      version,
      authorize,
    );
    this.reader = client;
    this.plugins = new CicdPluginActivator(client);
    this.apps = new CicdAppInstaller(client);
    this.writer = boundedPlatformWriter(new TableApiWriter(client));
    this.api = boundedPlatformApi(client);
  }
}
