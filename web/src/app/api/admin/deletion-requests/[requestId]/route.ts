import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/adminAuth';
import { updateDeletionRequestStatusAction } from '@/lib/adminData';

export async function POST(
  req: Request,
  context: { params: Promise<{ requestId: string }> }
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { requestId } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { status?: string };
  const status = body.status === 'DISMISSED' ? 'DISMISSED' : 'PROCESSED';

  try {
    await updateDeletionRequestStatusAction(decodeURIComponent(requestId), status);
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to update deletion request';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
