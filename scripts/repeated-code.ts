// Passages written twice in the product (ADR-0085): the same words, names included, so two things
// that only look alike are not accused. Imports are left out: every user of a library has them.
import ts from "typescript";
import { productTexts } from "./unused-exports";

// About ten lines of code. Shorter repeats are usually the language's own shapes.
const PASSAGE_WORDS = 60;

interface Word {
  readonly text: string;
  readonly line: number;
}

function wordsOf(path: string, text: string): Word[] {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const words: Word[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    const children = node.getChildren(source);
    for (const child of children) visit(child);
    if (children.length > 0) return;
    const start = node.getStart(source);
    const word = text.slice(start, node.end);
    if (word !== "") {
      words.push({ text: word, line: source.getLineAndCharacterOfPosition(start).line + 1 });
    }
  };
  visit(source);
  return words;
}

interface Place {
  readonly path: string;
  readonly words: readonly Word[];
  readonly at: number;
}

const passage = (place: Place, length: number): string =>
  place.words
    .slice(place.at, place.at + length)
    .map((word) => word.text)
    .join("\0");

// How many words both places share from where they start.
function shared(one: Place, other: Place): number {
  let length = 0;
  for (;;) {
    const word = one.words[one.at + length]?.text;
    if (word === undefined || word !== other.words[other.at + length]?.text) return length;
    length += 1;
  }
}

const linesOf = ({ path, words, at }: Place, length: number): string =>
  `${path}:${words[at]?.line}-${words[at + length - 1]?.line}`;

export function repeatedCode(
  files: ReadonlyMap<string, string>,
  passageWords = PASSAGE_WORDS,
): string[] {
  const seen = new Map<string, Place>();
  const repeats: string[] = [];
  for (const [path, text] of files) {
    const words = wordsOf(path, text);
    let at = 0;
    while (at + passageWords <= words.length) {
      const place = { path, words, at };
      const key = passage(place, passageWords);
      const first = seen.get(key);
      // A passage that overlaps itself is one long list, not a copy.
      if (first === undefined || (first.words === words && first.at + passageWords > at)) {
        if (first === undefined) seen.set(key, place);
        at += 1;
      } else {
        const length = shared(first, place);
        repeats.push(`${linesOf(place, length)} repeats ${linesOf(first, length)}`);
        at += length;
      }
    }
  }
  return repeats;
}

export const repeatedCodeIn = async (root: string): Promise<string[]> =>
  repeatedCode(await productTexts(root));
