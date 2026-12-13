import { describe, expect, it } from "bun:test";
import { browserCommand, openBrowser, runOpener } from "../../../src/adapters/console/open-browser";

const URL_ = "http://127.0.0.1:4170/?token=abc";

describe("opening the console in the browser", () => {
  it("uses each platform's own opener, and never a shell", () => {
    expect(browserCommand("darwin", URL_)).toEqual(["open", URL_]);
    expect(browserCommand("win32", URL_)).toEqual([
      "rundll32",
      "url.dll,FileProtocolHandler",
      URL_,
    ]);
    expect(browserCommand("linux", URL_)).toEqual(["xdg-open", URL_]);
  });

  it("says whether the browser opened, and never fails", async () => {
    const ran: string[][] = [];
    const ok = await openBrowser(URL_, "darwin", async (command) => {
      ran.push(command);
      return 0;
    });
    expect(ok).toBe(true);
    expect(ran).toEqual([["open", URL_]]);
    expect(await openBrowser(URL_, "linux", async () => 3)).toBe(false);
    expect(
      await openBrowser(URL_, "linux", async () => {
        throw new Error("no xdg-open");
      }),
    ).toBe(false);
  });

  it("runs the opener to its end, and an opener this computer lacks is a browser that did not open", async () => {
    expect(await runOpener([process.execPath, "--version"])).toBe(0);
    const missing = () => runOpener(["snagentic-no-such-opener"]);
    expect(await openBrowser(URL_, "linux", missing)).toBe(false);
  });
});
