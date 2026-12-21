// A command as the console offers it, and the form its own options make (ADR-0071, phase 3).
// The page knows no option by name but the instance and the accelerator, which it fills in with
// the ones in use, and `confirm`, which is its own question before anything changes.

export interface Offer {
  readonly name: string;
  readonly summary: string;
  readonly section: string;
  readonly details: string;
  readonly effects: string;
  readonly arguments: readonly string[];
  readonly readOnly: boolean;
  readonly fields: readonly Field[];
  // It takes the person's confirmation as an option of its own.
  readonly confirms: boolean;
}

export interface Field {
  readonly name: string;
  readonly hint: string;
  readonly kind: "text" | "number" | "tick" | "choice" | "list";
  readonly required: boolean;
  readonly options: readonly string[];
  readonly initial: string | boolean;
}

export type Values = Readonly<Record<string, string | boolean>>;

const read = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const texts = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

const KINDS: Readonly<Record<string, Field["kind"]>> = {
  boolean: "tick",
  integer: "number",
  number: "number",
  array: "list",
};

function fieldOf(name: string, schema: unknown, required: boolean): Field {
  const options = texts(read(schema, "enum"));
  const kind = options.length > 0 ? "choice" : (KINDS[text(read(schema, "type"))] ?? "text");
  const given = read(schema, "default");
  const initial =
    kind === "tick"
      ? given === true
      : ["string", "number"].includes(typeof given)
        ? String(given)
        : "";
  return { name, hint: text(read(schema, "description")), kind, required, options, initial };
}

// The person's own order first: the arguments, then what must be given, then the rest.
function ordered(fields: readonly Field[], first: readonly string[]): readonly Field[] {
  const rank = (field: Field): number => {
    const at = first.indexOf(field.name);
    return at >= 0 ? at : field.required ? first.length : first.length + 1;
  };
  return [...fields].sort((a, b) => rank(a) - rank(b));
}

function offerOf(useCase: unknown): Offer | null {
  const name = text(read(useCase, "name"));
  if (name === "") return null;
  const input = read(useCase, "input");
  const properties = read(input, "properties");
  const names =
    typeof properties === "object" && properties !== null ? Object.keys(properties) : [];
  const required = texts(read(input, "required"));
  const first = texts(read(useCase, "arguments"));
  const fields = names
    .filter((n) => n !== "confirm")
    .map((n) => fieldOf(n, read(properties, n), required.includes(n)));
  return {
    name,
    summary: text(read(useCase, "summary")),
    section: text(read(useCase, "section")),
    details: text(read(useCase, "details")),
    effects: text(read(useCase, "effects")),
    arguments: first,
    // Anything not said to be read-only is treated as changing something.
    readOnly: read(read(useCase, "flags"), "readOnly") === true,
    fields: ordered(fields, first),
    confirms: names.includes("confirm"),
  };
}

export const offersIn = (useCases: readonly unknown[]): readonly Offer[] =>
  useCases.map(offerOf).filter((offer) => offer !== null);

// Commands with a screen of their own, which asks what a generated form would not: an install's
// plan and whose instance the demo data is for.
export const OWN_SCREENS: Readonly<
  Record<string, { readonly action: string; readonly title: string }>
> = {
  "accelerator install": { action: "board", title: "Install modules" },
  onboard: { action: "add-instance", title: "Connect an instance" },
  "settings save": { action: "open-settings", title: "Settings" },
};

// What a command starts from: the instance and the accelerator in use, then its defaults.
export function startOf(
  offer: Offer,
  using: { readonly instance: string | null; readonly pack: string | null },
  given: Values = {},
): Values {
  const known: Values = {
    ...(using.instance === null ? {} : { instance: using.instance }),
    ...(using.pack === null ? {} : { pack: using.pack }),
    ...given,
  };
  return Object.fromEntries(offer.fields.map((f) => [f.name, known[f.name] ?? f.initial]));
}

const lines = (value: string): string[] =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

function given(field: Field, value: string | boolean | undefined): unknown {
  if (field.kind === "tick") return value === field.initial ? undefined : value === true;
  const typed = typeof value === "string" ? value.trim() : "";
  if (field.kind === "list") return lines(typed).length === 0 ? undefined : lines(typed);
  if (typed === "") return undefined;
  return field.kind === "number" ? Number(typed) : typed;
}

// The command's input: only what was given, so its own defaults hold.
export function inputOf(offer: Offer, values: Values, confirmed: boolean): Record<string, unknown> {
  const entries = offer.fields
    .map((f): [string, unknown] => [f.name, given(f, values[f.name])])
    .filter(([, value]) => value !== undefined);
  return {
    ...Object.fromEntries(entries),
    ...(offer.confirms && confirmed ? { confirm: true } : {}),
  };
}

export const missing = (offer: Offer, values: Values): readonly string[] =>
  offer.fields
    .filter((f) => f.required && f.kind !== "tick" && given(f, values[f.name]) === undefined)
    .map((f) => f.name);

// It was asked to bring fictional data: the person says whose instance it is (owner, 2026-12-20).
export const bringsDemo = (values: Values): boolean =>
  values["demo"] === true || values["demoData"] === true;
