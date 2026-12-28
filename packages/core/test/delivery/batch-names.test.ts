import { describe, expect, it } from "bun:test";
import * as fc from "fast-check";
import {
  batchName,
  batchUpdateSets,
  inBatch,
  updateSetName,
} from "../../src/delivery/domain/batch";
import { UPDATE_SET_NAME_LIMIT } from "../../src/kernel/update-set-name";

// sys_update_set.name holds 80 characters; the platform cuts a longer name when it stores it.
const LONG = "ITSM accelerator: incident swarming: knowledge in the discussion 0.19.0";
const platformCut = (name: string) => name.slice(0, 80);

describe("update set names", () => {
  it("keeps a name that fits the platform's 80 characters as it is", () => {
    expect(batchName("itsm 0.19.0 upgrade")).toBe("snagentic: itsm 0.19.0 upgrade");
    expect(updateSetName("itsm 0.19.0 upgrade", "sn_std_tkt")).toBe(
      "snagentic: itsm 0.19.0 upgrade [sn_std_tkt]",
    );
  });

  it("shortens a longer name to 80 characters, ending in a hash of the full name", () => {
    const name = batchName(LONG);
    expect(name).toHaveLength(UPDATE_SET_NAME_LIMIT);
    expect(name).toStartWith("snagentic: ITSM accelerator: incident swarming: knowledge in");
    expect(name).toMatch(/ ~[0-9a-f]{8}$/);
    // Two labels the platform's cut would merge stay apart.
    expect(batchName(`${LONG}.1`)).not.toBe(batchName(`${LONG}.2`));
  });

  it("keeps a child's scope when it shortens the child's name", () => {
    const name = updateSetName(LONG, "sn_oe_sfs");
    expect(name).toHaveLength(UPDATE_SET_NAME_LIMIT);
    expect(name).toEndWith(" [sn_oe_sfs]");
    expect(inBatch(LONG, name)).toBe(true);
  });

  it("counts the platform's cut of a long name as the batch's: sets made before names were shortened", () => {
    expect(inBatch(LONG, platformCut(`snagentic: ${LONG}`))).toBe(true);
    expect(inBatch(LONG, platformCut(`snagentic: ${LONG} [sn_oe_sfs]`))).toBe(true);
    expect(inBatch(LONG, "snagentic: ITSM accelerator: incident swarming: knowledge")).toBe(false);
  });

  it("never counts another label's update set as the batch's", () => {
    expect(inBatch("L", "snagentic: L2")).toBe(false);
    expect(inBatch("L", "snagentic: L2 [x_y]")).toBe(false);
    expect(inBatch("L", "snagentic: L [x_y]")).toBe(true);
  });

  it("names every update set of a batch within 80 characters, each found as the batch's (property)", () => {
    const label = fc.string({ minLength: 1, maxLength: 120 });
    const scope = fc.stringMatching(/^[a-z][a-z0-9_]{0,17}$/);
    fc.assert(
      fc.property(label, fc.array(scope, { maxLength: 4 }), (l, scopes) => {
        const names = batchUpdateSets(l, ["global", ...scopes]);
        expect(new Set(names).size).toBe(names.length);
        for (const name of names) {
          expect(name.length).toBeLessThanOrEqual(UPDATE_SET_NAME_LIMIT);
          expect(inBatch(l, name)).toBe(true);
        }
      }),
    );
  });
});
