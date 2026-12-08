import { describe, expect, it } from "bun:test";
import { uncapturedNames } from "@snagentic/core";

const unit = (updateName: string, table: string, extra: Record<string, unknown> = {}) => ({
  updateName,
  table,
  captured: false,
  applied: true,
  refused: null,
  ...extra,
});

describe("the names an install reports as not in the update set", () => {
  it("names records whose load the update set did not record", () => {
    expect(
      uncapturedNames([
        unit("sc_cat_item_p1", "sc_cat_item"),
        unit("sys_x_1", "sys_script", { captured: true }),
        unit("sc_cat_item_p2", "sc_cat_item", { applied: false }),
      ]),
    ).toEqual(["sc_cat_item_p1", "sc_cat_item_p2"]);
  });

  // pdi15, 2026-12-08: both flows were in the update set under their names; their captures
  // differed from the build, which their mismatch lines say.
  it("leaves out refused loads and flows or actions whose mismatch explains the capture", () => {
    expect(
      uncapturedNames([
        unit("sys_hub_flow_4c99e402736712aacf9d52922195a124", "sys_hub_flow", { applied: false }),
        unit("sys_hub_action_type_definition_a", "sys_hub_action_type_definition", {
          applied: false,
        }),
        unit("pa_indicators_m1", "pa_indicators", { refused: "permission denied" }),
      ]),
    ).toEqual([]);
  });
});
