import { NextResponse } from 'next/server';
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionToken,
  getAdminPasscode,
  isAdminAuthConfigured,
  isAdminAuthenticated,
} from '@/lib/adminAuth';

export async function GET() {
  const authenticated = await isAdminAuthenticated();
  return NextResponse.json({
    authenticated,
    configured: isAdminAuthConfigured(),
  });
}

export async function POST(req: Request) {
  try {
    if (!isAdminAuthConfigured()) {
      return NextResponse.json(
        { error: 'ADMIN_DASHBOARD_PASSWORD is not configured on the server.' },
        { status: 503 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as { password?: string };
    const provided = String(body.password || '').trim();
    if (!provided || provided !== getAdminPasscode()) {
      return NextResponse.json(
        { error: 'Invalid admin passcode' },
        { status: 401 }
      );
    }

    const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const isHttps = forwardedProto === 'https' || req.url.startsWith('https://');

    const token = createAdminSessionToken();
    const res = NextResponse.json({ ok: true });
    res.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' && isHttps,
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  } catch {
    return NextResponse.json({ error: 'Authentication failed' }, { status: 400 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return res;
}
