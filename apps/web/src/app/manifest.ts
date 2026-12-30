import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'AISOLOGY — The Study of Superintelligence',
    short_name: 'AISOLOGY',
    description:
      'AISOLOGY (aisology.win) — The Study of Superintelligence. A scholarly AI educational platform for 300×8 structured study, timed CBT mock exams, bilingual AI doubt solving, and subject mastery.',
    categories: ['education', 'books', 'reference'],
    start_url: '/',
    display: 'standalone',
    background_color: '#060A14',
    theme_color: '#059669',
    icons: [
      {
        src: '/icon',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icon',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
