/** @type {import('next').NextConfig} */
const nextConfig = {
  // Every page is static: the site reads no domain data and calls no API, so
  // `next build` writes plain HTML to out/, which any static host serves.
  output: "export",
  poweredByHeader: false,
  // A static export has no image server: the captures in public/screens are
  // already sized and compressed, and are served as they are.
  images: { unoptimized: true },
}

export default nextConfig
