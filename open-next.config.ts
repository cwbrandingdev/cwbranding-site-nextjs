import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import type { OpenNextConfig } from "@opennextjs/cloudflare";

const config = defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
});

// No Workers, cookies do middleware sobrescrevem os do handler por padrão.
// Login/logout precisam que o Set-Cookie do handler prevaleça.
export default {
  ...config,
  dangerous: {
    ...config.dangerous,
    headersAndCookiesPriority(event) {
      const path = event.rawPath ?? "";
      if (path.startsWith("/api/admin/")) return "handler";
      if (event.method === "POST" && event.headers?.["next-action"]) return "handler";
      return "middleware";
    },
  },
} satisfies OpenNextConfig;
