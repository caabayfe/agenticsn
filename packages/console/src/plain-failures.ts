// The failures a person at the page meets first, in the page's own words and with the button that
// solves them. They are known by their code; any other is shown as the use case said it.

interface PlainFailure {
  readonly title: string;
  readonly next: string;
  // The button that solves it: signs in, or reads the instance again.
  readonly action: { readonly does: "sign-in" | "refresh"; readonly label: string } | null;
}

const SIGN_IN = { does: "sign-in", label: "Sign in" } as const;

const PLAIN: Readonly<Record<string, PlainFailure>> = {
  "credentials-missing": {
    title: "You are not signed in to this instance",
    next: "This computer holds no password for it. Sign in, then try again.",
    action: SIGN_IN,
  },
  "authentication-failed": {
    title: "The instance did not accept the saved password",
    next: "It may have been changed. Sign in again, then try again.",
    action: SIGN_IN,
  },
  "instance-hibernating": {
    title: "The instance is asleep",
    next: "Personal developer instances sleep when nobody uses them. Sign in at developer.servicenow.com, start the instance, wait a few minutes and try again.",
    action: null,
  },
  "instance-unreachable": {
    title: "The instance does not answer",
    next: "Check that you are connected to the network, or to the client's VPN, and that the instance opens in your browser. Then try again.",
    action: null,
  },
  "request-timed-out": {
    title: "The instance is too busy to answer",
    next: "Nothing is wrong with your answers. Wait a few minutes and try again.",
    action: null,
  },
  "nothing-pulled": {
    title: "The instance has not been read yet",
    next: "Read it once: this changes nothing on it.",
    action: { does: "refresh", label: "Read the instance" },
  },
};

export const plainly = (code: string): PlainFailure | null =>
  Object.hasOwn(PLAIN, code) ? (PLAIN[code] ?? null) : null;
