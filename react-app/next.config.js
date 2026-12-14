import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
  trailingSlash: true, // Consistent URLs with trailing slashes
  // Removed output: 'export' - using full Next.js features on Vercel
  // Removed images.unoptimized - using Vercel's automatic image optimization
  turbopack: {
    root: __dirname,
  },
  // Browser-cache images in public/assets for a week (Vercel default is no caching)
  async headers() {
    return [
      {
        source: '/assets/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }],
      },
    ]
  },
}

export default nextConfig
