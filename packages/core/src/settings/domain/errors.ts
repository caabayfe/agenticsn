import { SnagenticError } from "../../kernel/errors";

export class SettingsUnreadableError extends SnagenticError {
  constructor(reason: string) {
    super(
      "settings-unreadable",
      "precondition",
      `the saved settings cannot be read: ${reason}`,
      "upgrade snagentic, or move the settings file away and save the settings again; snagentic settings show names the file",
    );
  }
}

export class SettingsFolderError extends SnagenticError {
  constructor(folder: string, reason: string, hint: string) {
    super("settings-folder", "usage", `${folder} ${reason}`, hint);
  }
}
