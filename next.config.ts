import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: 'security',
  },
  // A package-lock.json in a parent folder makes Next.js guess the wrong workspace root.
  turbopack: {
    root: __dirname,
  },
}

export default nextConfig
