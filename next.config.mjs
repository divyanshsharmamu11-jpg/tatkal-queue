/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config) => {
    config.resolve.fallback = { fs: false, path: false, os: false, encoding: false };
    return config;
  },
};

export default nextConfig;
