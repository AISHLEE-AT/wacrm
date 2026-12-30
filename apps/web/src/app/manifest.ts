import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'AISOLOGY — The Study of Super-Intelligence',
    short_name: 'AISOLOGY',
    description:
      'AISOLOGY — The Study of Super-Intelligence by Aishlee Technology (aisology.win). LKG–Class 12 study plans, timed CBT mock exams, bilingual AI tutor, college admissions counseling & revision vault (Ages 3–25).',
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
