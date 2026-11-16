import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'TalaRide',
    short_name: 'TalaRide',
    description: 'Car-care log that works offline',
    start_url: '/',
    display: 'standalone',
    background_color: '#faf8ff',
    theme_color: '#903f00',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
