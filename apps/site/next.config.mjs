/** @type {import('next').NextConfig} */
const nextConfig = {
  // Every page is static: the site reads no domain data and calls no API, so
  // `next build` writes plain HTML to out/, which any static host serves.
  output: "export",
  poweredByHeader: false,
  experimental: {
    // No upgrade notice may stop an agent's dev server or build: security
    // upgrades of Next arrive as pull requests of their own.
    agentUpgrade: false,
  },
}

export default nextConfig
