import { describe, expect, it } from "bun:test";
import { INITIAL } from "../src/state";
import { BOARD, onBoard, play } from "./support/samples";

describe("arranging the board", () => {
  it("starts by process, with everything shown and nothing folded or open", () => {
    const { groupBy, show, folded, opened } = onBoard();
    expect({ groupBy, show, folded, opened }).toEqual({
      groupBy: "process",
      show: "all",
      folded: [],
      opened: null,
    });
  });

  it("asks the console nothing", () => {
    const played = play(
      [
        { type: "group", by: "licence" },
        { type: "show", show: "left" },
        { type: "fold", group: "licence:" },
        { type: "detail", module: "incident" },
        { type: "tick-group", group: "licence:" },
      ],
      onBoard(),
    );
    expect(played.effects).toEqual([]);
  });

  it("folds a group and unfolds it, and forgets the folds of the other grouping", () => {
    const folded = play([{ type: "fold", group: "process:incident" }], onBoard()).state;
    expect(folded.folded).toEqual(["process:incident"]);
    expect(play([{ type: "fold", group: "process:incident" }], folded).state.folded).toEqual([]);
    const regrouped = play([{ type: "group", by: "licence" }], folded).state;
    expect(regrouped.groupBy).toBe("licence");
    expect(regrouped.folded).toEqual([]);
  });

  it("folds and ticks by licence on a pack that names no process", () => {
    const plain = {
      ...BOARD,
      processes: [],
      modules: BOARD.modules.map((m) => ({ ...m, process: null })),
    };
    const folded = play([{ type: "fold-all", on: true }], onBoard(plain)).state;
    expect(folded.folded).toEqual(["licence:", "licence:itsm-pro"]);
    const ticked = play([{ type: "tick-group", group: "licence:" }], onBoard(plain)).state;
    expect(ticked.ticked).toEqual(["incident", "on-call"]);
  });

  it("folds every group of the grouping at once, and unfolds them", () => {
    const folded = play([{ type: "fold-all", on: true }], onBoard()).state;
    expect(folded.folded).toEqual(["process:shared", "process:incident", "process:"]);
    expect(play([{ type: "fold-all", on: false }], folded).state.folded).toEqual([]);
    expect(play([{ type: "fold-all", on: true }], INITIAL).state.folded).toEqual([]);
    const running = play([{ type: "refresh" }, { type: "fold-all", on: true }], onBoard()).state;
    expect(running.folded).toHaveLength(3);
  });

  it("ticks every module of a group that can be ticked, once", () => {
    const one = play([{ type: "tick", module: "on-call", on: true }], onBoard()).state;
    const all = play([{ type: "tick-group", group: "process:incident" }], one).state;
    expect(all.ticked).toEqual(["on-call", "incident"]);
    // Installed and blocked modules are never ticked.
    expect(play([{ type: "tick-group", group: "process:shared" }], onBoard()).state.ticked).toEqual(
      [],
    );
    expect(play([{ type: "tick-group", group: "process:" }], onBoard()).state.ticked).toEqual([]);
    expect(play([{ type: "tick-group", group: "nope" }], onBoard()).state.ticked).toEqual([]);
    expect(play([{ type: "tick-group", group: "process:" }], INITIAL).state.ticked).toEqual([]);
  });

  it("ticks nothing on an instance the console does not install on", () => {
    const readOnly = onBoard({ ...BOARD, kind: "production" }, []);
    expect(
      play([{ type: "tick-group", group: "process:incident" }], readOnly).state.ticked,
    ).toEqual([]);
  });

  it("keeps the grouping, and drops the folds and the open module, on another instance or pack", () => {
    const arranged = play(
      [
        { type: "group", by: "licence" },
        { type: "show", show: "left" },
        { type: "fold", group: "licence:" },
        { type: "detail", module: "incident" },
      ],
      onBoard(),
    ).state;
    const { groupBy, show, folded, opened } = play(
      [{ type: "choose", pack: "ai" }],
      arranged,
    ).state;
    expect({ groupBy, show, folded, opened }).toEqual({
      groupBy: "licence",
      show: "left",
      folded: [],
      opened: null,
    });
  });

  it("stays possible while a run is followed, except ticking", () => {
    const running = play([{ type: "refresh" }], onBoard()).state;
    const arranged = play(
      [
        { type: "group", by: "licence" },
        { type: "show", show: "left" },
        { type: "fold", group: "licence:" },
        { type: "detail", module: "incident" },
        { type: "tick-group", group: "licence:" },
      ],
      running,
    ).state;
    expect(arranged.groupBy).toBe("licence");
    expect(arranged.show).toBe("left");
    expect(arranged.folded).toEqual(["licence:"]);
    expect(arranged.opened).toBe("incident");
    expect(arranged.ticked).toEqual([]);
    expect(arranged.working?.asked).toBe("pull");
  });
});
