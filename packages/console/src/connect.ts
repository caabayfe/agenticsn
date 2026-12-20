// What the person answers to connect an instance: the input of `onboard` (ADR-0056), as typed.
// What each answer must be is `onboard`'s to say; this only holds them.
import type { Instance, OnboardInput } from "./api";

export interface ConnectForm {
  readonly url: string;
  readonly name: string;
  readonly kind: Instance["kind"];
  // The person said the user can only read the instance: asked for a test or a production one.
  readonly readOnly: boolean;
  readonly username: string;
  readonly clientId: string;
  // The workspace's folder. Empty leaves it to `onboard`.
  readonly path: string;
}

export const NO_CONNECTION: ConnectForm = {
  url: "",
  name: "",
  kind: "development",
  readOnly: false,
  username: "",
  clientId: "",
  path: "",
};

// The answers `onboard` cannot be asked without.
export const incomplete = (form: ConnectForm): boolean =>
  [form.url, form.name, form.username].some((answer) => answer.trim() === "");

export function onboardInput(form: ConnectForm): OnboardInput {
  const clientId = form.clientId.trim();
  const path = form.path.trim();
  return {
    url: form.url.trim(),
    name: form.name.trim(),
    username: form.username.trim(),
    kind: form.kind,
    ...(form.kind === "development" ? {} : { acknowledgeReadOnly: form.readOnly }),
    ...(clientId === "" ? {} : { clientId }),
    ...(path === "" ? {} : { path }),
  };
}
