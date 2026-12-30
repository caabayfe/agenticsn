// Public API of @snagentic/console: the page's pure parts. The page itself is page/main.ts,
// bundled for the browser by the build.
export { type Action, step } from "./flow";
export { storyKey } from "./flow-story";
export { type Effect, INITIAL, type State, type Step } from "./state";
export { type Painted, tint, view } from "./view";
