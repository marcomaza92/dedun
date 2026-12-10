import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Avatars are up to 2 MiB; the default limit for server actions is 1 MB.
    serverActions: { bodySizeLimit: "3mb" },
  },
};

export default nextConfig;
