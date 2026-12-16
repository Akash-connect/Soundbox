import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/adminAuth';
import { restoreDeviceAdminAction } from '@/lib/adminData';

export async function POST(
  _req: Request,
  context: { params: Promise<{ deviceId: string }> }
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { deviceId } = await context.params;
  try {
    await restoreDeviceAdminAction(decodeURIComponent(deviceId));
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to restore device';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
