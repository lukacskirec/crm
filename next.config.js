/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  // which deploy this is: the app compares it with /api/build to offer "Update ready – tap to refresh",
  // and registers the service worker as /sw.js?v=<build> so each deploy installs a fresh one
  env: { NEXT_PUBLIC_BUILD_ID: (process.env.VERCEL_GIT_COMMIT_SHA || "dev").slice(0, 12) },
};
module.exports = nextConfig;
