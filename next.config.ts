import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["*.coze.site", "127.0.0.1", "localhost"],
  reactStrictMode: false,
};

export default nextConfig;
