// What a set-up may do without asking again (ADR-0082), in the person's words. The console checks
// the plan against it; nothing is ticked for them, and nothing is remembered.
import type { InstallInput } from "./api";

export type Limit = NonNullable<InstallInput["allow"]>[number];

interface Words {
  readonly label: string;
  readonly hint: string;
}

export const LIMITS: Readonly<Record<Limit, Words>> = {
  plugins: {
    label: "Turn on the plugins the modules need",
    hint: "ServiceNow cannot turn a plugin off again.",
  },
  "store-apps": {
    label: "Install or update the store applications they need",
    hint: "An installed application is removed in ServiceNow, not here.",
  },
  "app-updates": {
    label: "Bring every other store application to its latest version",
    hint: "It can change what people see. ServiceNow can undo them together for some days.",
  },
  settings: {
    label: "Set ServiceNow settings that nobody has changed",
    hint: "Its skills and assistants too. A value someone chose on the instance stays.",
  },
};

// Said on the form and while it installs.
export const INSIDE_LIMITS =
  "It reads the instance first. If the plan does more than you allowed, it changes nothing and asks you.";

export const isLimit = (value: string): value is Limit => Object.hasOwn(LIMITS, value);
