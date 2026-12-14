import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/adminAuth';
import { getAdminDashboardSnapshot } from '@/lib/adminData';

export async function GET() {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const snapshot = await getAdminDashboardSnapshot();
    return NextResponse.json(snapshot);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to load admin overview';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
