import { describe, expect, it } from "bun:test";
import { cookieName, guard } from "../../src/console/guard";

// Safety invariants of the local console (ADR-0071, decision 4): never weaken these.
const ACCESS = { host: "127.0.0.1:4170", token: "t".repeat(43) };
const COOKIE = `${cookieName(ACCESS.host)}=${ACCESS.token}`;

function request(
  path: string,
  options: { method?: string; headers?: Record<string, string>; host?: string | null } = {},
): Request {
  const { host = ACCESS.host } = options;
  const headers = new Headers(options.headers);
  if (host !== null) headers.set("host", host);
  return new Request(`http://${ACCESS.host}${path}`, { method: options.method ?? "GET", headers });
}

const statusOf = (result: ReturnType<typeof guard>) =>
  result.kind === "allowed" ? 200 : result.response.status;

describe("the console's request guard (ADR-0071)", () => {
  it("allows a request that carries the token's cookie", () => {
    expect(guard(request("/api/use-cases", { headers: { cookie: COOKIE } }), ACCESS)).toEqual({
      kind: "allowed",
    });
    const among = `theme=dark; ${COOKIE}; other=1`;
    expect(guard(request("/", { headers: { cookie: among } }), ACCESS).kind).toBe("allowed");
  });

  it("refuses a request without the token", () => {
    expect(statusOf(guard(request("/"), ACCESS))).toBe(401);
    expect(statusOf(guard(request("/api/use-cases"), ACCESS))).toBe(401);
  });

  it("refuses a wrong token, in the cookie or in the address", () => {
    const wrong = `${cookieName(ACCESS.host)}=${"x".repeat(43)}`;
    expect(statusOf(guard(request("/", { headers: { cookie: wrong } }), ACCESS))).toBe(401);
    expect(statusOf(guard(request("/?token=nope"), ACCESS))).toBe(401);
    const prefix = `${cookieName(ACCESS.host)}=${ACCESS.token.slice(0, 10)}`;
    expect(statusOf(guard(request("/", { headers: { cookie: prefix } }), ACCESS))).toBe(401);
  });

  it("refuses another Host, so a name that resolves to 127.0.0.1 cannot drive it", () => {
    const headers = { cookie: COOKIE };
    expect(statusOf(guard(request("/", { headers, host: "evil.example" }), ACCESS))).toBe(403);
    expect(statusOf(guard(request("/", { headers, host: "localhost:4170" }), ACCESS))).toBe(403);
    expect(statusOf(guard(request("/", { headers, host: "127.0.0.1:9999" }), ACCESS))).toBe(403);
    expect(statusOf(guard(request("/", { headers, host: null }), ACCESS))).toBe(403);
  });

  it("refuses another Origin, so a page open in the browser cannot drive it", () => {
    const from = (origin: string) => ({ cookie: COOKIE, origin });
    expect(
      statusOf(guard(request("/api/use-cases", { headers: from("https://evil.example") }), ACCESS)),
    ).toBe(403);
    expect(
      statusOf(
        guard(request("/api/use-cases", { headers: from("http://127.0.0.1:9999") }), ACCESS),
      ),
    ).toBe(403);
    expect(statusOf(guard(request("/", { headers: from("null") }), ACCESS))).toBe(403);
    expect(
      guard(request("/api/use-cases", { headers: from("http://127.0.0.1:4170") }), ACCESS).kind,
    ).toBe("allowed");
  });

  it("takes a request that changes something only from its own page", () => {
    const post = (headers: Record<string, string>) =>
      guard(request("/api/runs", { method: "POST", headers }), ACCESS);
    // A browser always names the origin of a POST: without one it is not the console's page.
    expect(statusOf(post({ cookie: COOKIE }))).toBe(403);
    expect(post({ cookie: COOKIE, origin: "http://127.0.0.1:4170" }).kind).toBe("allowed");
    expect(statusOf(post({ origin: "http://127.0.0.1:4170" }))).toBe(401);
  });

  it("exchanges the token for a cookie and takes it out of the address", () => {
    const result = guard(request(`/?token=${ACCESS.token}`), ACCESS);
    expect(result.kind).toBe("exchange");
    if (result.kind !== "exchange") return;
    expect(result.response.status).toBe(303);
    expect(result.response.headers.get("location")).toBe("/");
    expect(result.response.headers.get("set-cookie")).toBe(
      `${cookieName(ACCESS.host)}=${ACCESS.token}; HttpOnly; SameSite=Strict; Path=/`,
    );
    expect(result.response.headers.get("cache-control")).toBe("no-store");
  });

  it("takes the token only on the page's own address", () => {
    expect(statusOf(guard(request(`/api/use-cases?token=${ACCESS.token}`), ACCESS))).toBe(401);
    const post = request(`/?token=${ACCESS.token}`, {
      method: "POST",
      headers: { origin: "http://127.0.0.1:4170" },
    });
    expect(statusOf(guard(post, ACCESS))).toBe(401);
  });

  it("names its cookie after the port, so two consoles keep their own", () => {
    expect(cookieName("127.0.0.1:4170")).toBe("snagentic_console_4170");
    expect(cookieName("127.0.0.1:4171")).not.toBe(cookieName("127.0.0.1:4170"));
    const other = `${cookieName("127.0.0.1:4171")}=${ACCESS.token}`;
    expect(statusOf(guard(request("/", { headers: { cookie: other } }), ACCESS))).toBe(401);
  });

  it("says nothing of why in a refusal", async () => {
    const refused = guard(request("/", { host: "evil.example" }), ACCESS);
    if (refused.kind !== "refused") throw new Error("expected a refusal");
    expect(await refused.response.text()).toBe("refused");
  });
});
