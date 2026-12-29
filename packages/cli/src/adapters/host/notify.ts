import type { Notice } from "../../console/notices";
import { childEnvironment } from "../child-environment";

// Shows a notification with the system's own command (ADR-0090). The texts are arguments or
// environment values, never part of a script. A computer that shows none costs nothing.

const TITLE = "SNAGENTIC_NOTICE_TITLE";
const TEXT = "SNAGENTIC_NOTICE_TEXT";

const MAC = [
  "on run argv",
  "display notification (item 2 of argv) with title (item 1 of argv)",
  "end run",
];

// Windows PowerShell's own application id: a notification must belong to an installed program.
const WINDOWS = `
$ErrorActionPreference = "Stop"
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$texts = $xml.GetElementsByTagName("text")
$null = $texts.Item(0).AppendChild($xml.CreateTextNode($env:${TITLE}))
$null = $texts.Item(1).AppendChild($xml.CreateTextNode($env:${TEXT}))
$app = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe"
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
`;

export function noticeCommand(platform: string, { title, text }: Notice): string[] {
  if (platform === "darwin") {
    return ["osascript", ...MAC.flatMap((line) => ["-e", line]), title, text];
  }
  if (platform === "win32") {
    return ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", WINDOWS];
  }
  return ["notify-send", "--app-name=snagentic", title, text];
}

const spawnQuietly = (command: string[], notice: Notice): unknown =>
  Bun.spawn(command, {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    windowsHide: true,
    env: childEnvironment({ [TITLE]: notice.title, [TEXT]: notice.text }),
  });

export function notify(
  notice: Notice,
  platform: string = process.platform,
  spawn: (command: string[], notice: Notice) => unknown = spawnQuietly,
): void {
  try {
    spawn(noticeCommand(platform, notice), notice);
  } catch {
    // No such command here.
  }
}
