/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: [
    '@stockwars/api-client',
    '@stockwars/config',
    '@stockwars/design-tokens',
    '@stockwars/types',
  ],
};

export default nextConfig;
