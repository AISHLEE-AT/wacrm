import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const ociRes = await fetch('https://api.aisology.win/api/auth/mode/switch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });
    const data = await ociRes.json().catch(() => ({}));
    return NextResponse.json(data, { status: ociRes.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Mode switch failed';
    return NextResponse.json({ status: 'error', error: message }, { status: 500 });
  }
}
