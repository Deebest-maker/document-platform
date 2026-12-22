/**
 * Entry point of the site's Cloudflare Worker (M8B, ADR-041).
 *
 * `wrangler.jsonc` runs this Worker first only for `/api/processor/*`. Every
 * other request is answered from the static files without invoking any code
 * (static asset requests are free and unmetered). The fall-through below is a
 * safety net if that setting is ever widened.
 */

import {
  API_PREFIX,
  handleProcessorRequest,
  type ProcessorEnv,
} from "./processor-proxy";

interface Env extends ProcessorEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (
      pathname === API_PREFIX.slice(0, -1) ||
      pathname.startsWith(API_PREFIX)
    ) {
      return handleProcessorRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};

export default worker;
