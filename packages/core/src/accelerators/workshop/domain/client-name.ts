import { InvalidInputError } from "../../../kernel/errors";

// A client's name is also the name of their folder, on any computer.
const NAME = /^[\p{L}\p{N}](?:[\p{L}\p{N} ._&'-]{0,58}[\p{L}\p{N}])?$/u;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

export function clientName(text: string): string {
  const name = text.trim().normalize("NFC");
  if (NAME.test(name) && !RESERVED.test(name)) return name;
  throw new InvalidInputError(
    "a client's name is 60 letters, digits, spaces or . _ - & ' at most, and starts and ends with a letter or a digit",
  );
}
