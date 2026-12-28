import { describe, expect, it } from "bun:test";
import { INITIAL } from "../src/state";
import { BOARD, onBoard, play } from "./support/samples";

describe("arranging the modules (ADR-0077)", () => {
  it("starts by process, one line each: everything shown and nothing opened", () => {
    expect(onBoard()).toMatchObject({
      groupBy: "process",
      show: "all",
      unfolded: [],
      query: "",
      selecting: false,
    });
  });

  it("asks the console nothing", () => {
    const played = play(
      [
        { type: "group", by: "licence" },
        { type: "show", show: "left" },
        { type: "fold", group: "licence:" },
        { type: "search", text: "sla" },
        { type: "select", on: true },
      ],
      onBoard(),
    );
    expect(played.effects).toEqual([]);
  });

  it("opens a group and closes it, and forgets what was open in the other grouping", () => {
    const open = play([{ type: "fold", group: "process:incident" }], onBoard()).state;
    expect(open.unfolded).toEqual(["process:incident"]);
    expect(play([{ type: "fold", group: "process:incident" }], open).state.unfolded).toEqual([]);
    const regrouped = play([{ type: "group", by: "licence" }], open).state;
    expect(regrouped).toMatchObject({ groupBy: "licence", unfolded: [] });
  });

  it("opens by licence on a pack that names no process", () => {
    const plain = {
      ...BOARD,
      processes: [],
      modules: BOARD.modules.map((m) => ({ ...m, process: null })),
    };
    const open = play([{ type: "unfold-all", on: true }], onBoard(plain)).state;
    expect(open.unfolded).toEqual(["licence:", "licence:itsm-pro"]);
  });

  it("opens every group at once, and closes them", () => {
    const open = play([{ type: "unfold-all", on: true }], onBoard()).state;
    expect(open.unfolded).toEqual(["process:shared", "process:incident", "process:"]);
    expect(play([{ type: "unfold-all", on: false }], open).state.unfolded).toEqual([]);
    expect(play([{ type: "unfold-all", on: true }], INITIAL).state.unfolded).toEqual([]);
  });

  it("keeps the grouping, and drops the rest, on another instance or pack", () => {
    const arranged = play(
      [
        { type: "group", by: "licence" },
        { type: "show", show: "left" },
        { type: "fold", group: "licence:" },
        { type: "search", text: "sla" },
        { type: "select", on: true },
      ],
      onBoard(),
    ).state;
    expect(play([{ type: "choose", pack: "ai" }], arranged).state).toMatchObject({
      groupBy: "licence",
      show: "left",
      unfolded: [],
      query: "",
      selecting: false,
    });
  });

  it("stays possible while a run is followed, except choosing several", () => {
    const arranged = play(
      [
        { type: "refresh" },
        { type: "group", by: "licence" },
        { type: "fold", group: "licence:" },
        { type: "search", text: "sla" },
        { type: "select", on: true },
        { type: "tick", module: "incident", on: true },
      ],
      onBoard(),
    ).state;
    expect(arranged).toMatchObject({
      groupBy: "licence",
      unfolded: ["licence:"],
      query: "sla",
      selecting: false,
      ticked: [],
      working: { asked: "pull" },
    });
  });
});
