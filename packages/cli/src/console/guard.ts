// The checks every request to the local console passes before anything else looks at it
// (ADR-0071, decision 4). The console runs use cases as the person at the machine, so it must
// answer only its own page: not another page open in the browser, not a name that resolves to
// this machine, not another program. Pure: the token and the address are given.

export interface ConsoleAccess {
  // The server's own address as its page names it: 127.0.0.1:<port>.
  readonly host: string;
  // Made at start, kept in memory only.
  readonly token: string;
}

export type GuardResult =
  | { readonly kind: "allowed" }
  // The first request: the token leaves the address and becomes a cookie scripts cannot read.
  | { readonly kind: "exchange"; readonly response: Response }
  | { readonly kind: "refused"; readonly response: Response };

// Cookies are shared by every port of a host: the port in the name keeps two consoles apart.
export const cookieName = (host: string): string =>
  `snagentic_console_${host.slice(host.lastIndexOf(":") + 1)}`;

// A refusal never says which check failed.
const refused = (status: 401 | 403): GuardResult => ({
  kind: "refused",
  response: new Response("refused", { status, headers: { "cache-control": "no-store" } }),
});

// Compares every character whatever the first difference, so timing says nothing of the token.
function sameToken(given: string, token: string): boolean {
  let difference = given.length ^ token.length;
  for (let index = 0; index < token.length; index += 1) {
    difference |= (given.charCodeAt(index) || 0) ^ token.charCodeAt(index);
  }
  return difference === 0;
}

function cookieToken(request: Request, name: string): string | null {
  const cookies = (request.headers.get("cookie") ?? "").split(";");
  const found = cookies.map((cookie) => cookie.trim()).find((c) => c.startsWith(`${name}=`));
  return found === undefined ? null : found.slice(name.length + 1);
}

const READS = new Set(["GET", "HEAD"]);

export function guard(request: Request, access: ConsoleAccess): GuardResult {
  if (request.headers.get("host") !== access.host) return refused(403);
  const origin = request.headers.get("origin");
  const own = `http://${access.host}`;
  if (origin !== null && origin !== own) return refused(403);
  const reads = READS.has(request.method);
  // A browser names the origin of every request that changes something.
  if (!reads && origin !== own) return refused(403);
  const held = cookieToken(request, cookieName(access.host));
  if (held !== null && sameToken(held, access.token)) return { kind: "allowed" };
  const url = new URL(request.url);
  const given = url.searchParams.get("token");
  if (reads && url.pathname === "/" && given !== null && sameToken(given, access.token)) {
    return {
      kind: "exchange",
      response: new Response(null, {
        status: 303,
        headers: {
          location: "/",
          "set-cookie": `${cookieName(access.host)}=${access.token}; HttpOnly; SameSite=Strict; Path=/`,
          "cache-control": "no-store",
        },
      }),
    };
  }
  return refused(401);
}
