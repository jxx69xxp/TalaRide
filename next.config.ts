import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Local Supabase redirects sign-in links to 127.0.0.1:3000 (supabase/config.toml site_url).
  allowedDevOrigins: ["127.0.0.1"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
