import { NextResponse, type NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const phone = searchParams.get('phone') || '';
    const roleId = searchParams.get('role_id') || searchParams.get('hub') || 'student';

    const ociRes = await fetch(
      `https://api.aisology.win/api/auth/mode/status?phone=${encodeURIComponent(phone)}&role_id=${encodeURIComponent(roleId)}`,
      {
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      }
    );
    const data = await ociRes.json().catch(() => ({}));
    return NextResponse.json(data, { status: ociRes.status });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Mode status check failed';
    return NextResponse.json({ status: 'error', error: message }, { status: 500 });
  }
}
