// How hard an install works the instance (ADR-0079). A developer instance goes offline under a
// long load, so an install rests there between its modules, and longer after a plugin.

export const PACES = ["gentle", "steady"] as const;
export type Pace = (typeof PACES)[number];

// What a gentle install has just done, and the seconds it then rests.
export type Worked = "module" | "component";
export const REST_SECONDS: Readonly<Record<Worked, number>> = { module: 60, component: 300 };

// An instance that stops answering is asked again this often, for this long.
export const WAIT_SECONDS = { every: 60, upTo: 30 * 60 } as const;

const DEVELOPER_INSTANCE = /^https:\/\/dev\d+\.service-now\.com$/;

export const paceFor = (url: string): Pace => (DEVELOPER_INSTANCE.test(url) ? "gentle" : "steady");
