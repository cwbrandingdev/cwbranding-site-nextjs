// Entrada leve: middleware e handler do Next só carregam no pedido.
// Import estático deles estoura o limite de CPU na subida (erro 10021).
import { runWithCloudflareRequestContext } from "../.open-next/cloudflare/init.js";

type CfContext = { waitUntil(promise: Promise<unknown>): void; passThroughOnException(): void };

export default {
  async fetch(
    request: Request,
    env: Record<string, unknown>,
    ctx: CfContext,
  ): Promise<Response> {
    return runWithCloudflareRequestContext(request, env, ctx, async () => {
      const { maybeGetSkewProtectionResponse } = await import(
        "../.open-next/cloudflare/skew-protection.js"
      );
      const skewResponse = maybeGetSkewProtectionResponse(request);
      if (skewResponse) return skewResponse;

      const url = new URL(request.url);

      if (url.pathname.startsWith("/cdn-cgi/image/")) {
        const { handleCdnCgiImageRequest } = await import("../.open-next/cloudflare/images.js");
        return handleCdnCgiImageRequest(url, env);
      }

      const basePath = (globalThis as { __NEXT_BASE_PATH__?: string }).__NEXT_BASE_PATH__ ?? "";
      const trailing = (globalThis as { __TRAILING_SLASH__?: boolean }).__TRAILING_SLASH__
        ? "/"
        : "";
      if (url.pathname === `${basePath}/_next/image${trailing}`) {
        const { handleImageRequest } = await import("../.open-next/cloudflare/images.js");
        return handleImageRequest(url, request.headers, env);
      }

      const { handler: middlewareHandler } = await import("../.open-next/middleware/handler.mjs");
      const reqOrResp = await middlewareHandler(request, env, ctx);
      if (reqOrResp instanceof Response) return reqOrResp;

      const { handler } = await import("../.open-next/server-functions/default/handler.mjs");
      return handler(reqOrResp, env, ctx, request.signal);
    });
  },
};
