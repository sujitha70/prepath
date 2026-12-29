const backend =
  process.env.BACKEND_URL || process.env.NEXT_PUBLIC_BACKEND_URL || "https://prepath-api.vercel.app";

/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
