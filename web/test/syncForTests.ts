// both share the page's fetch, so they have to come from one bundle
export { setupFetch } from "../src/host/fetch";
export { filmLoads } from "../src/host/loading";
export { setupSubtitleSync, subtitleStatus } from "../src/subtitleSync";
