import type { MetadataRoute } from 'next';

// Install-only PWA: home-screen icon and standalone window. No service worker, so no private data is cached offline.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Finance Planner',
    short_name: 'Finance',
    description: 'Track accounts and everyday spending in separate personal and shared workspaces.',
    // The id keeps installs made when the app started at /workspaces; without it they would count as another app.
    id: '/workspaces',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#e0f2fe',
    theme_color: '#e0f2fe',
    icons: [
      { src: '/icon.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
