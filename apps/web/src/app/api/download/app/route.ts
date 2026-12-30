import { NextRequest, NextResponse } from 'next/server';

const R2_PUBLIC_BASE = (process.env.NEXT_PUBLIC_R2_PUBLIC_URL || 'https://r2.aisology.win').replace(/\/+$/, '');

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const platform = req.nextUrl.searchParams.get('platform');
  const apkKey = platform === 'flutter' ? 'supro-flutter.apk' : 'supro-app.apk';
  const targetUrl = `${R2_PUBLIC_BASE}/${apkKey}`;

  return NextResponse.redirect(targetUrl, {
    status: 307,
    headers: {
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
    },
  });
}
