import type { cli } from "../../cli/src/index";
import { own } from "./own";

export const usesTypes: typeof cli | typeof own = 1;
