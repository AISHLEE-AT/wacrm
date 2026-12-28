import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'SuprO Super App • மக்கள் AI',
    short_name: 'SuprO',
    description: 'Tamil Nadu Super App — Education (TutO/TestO), Family CRM, RideO, AgrO, DealO & WhatsApp/Telegram Automation.',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#0F172A',
    theme_color: '#10B981',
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
