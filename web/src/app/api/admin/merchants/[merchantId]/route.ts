import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/lib/adminAuth';
import {
  getAdminMerchantDetail,
  performMerchantAdminAction,
} from '@/lib/adminData';

export async function GET(
  _req: Request,
  context: { params: Promise<{ merchantId: string }> }
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { merchantId } = await context.params;
  try {
    const detail = await getAdminMerchantDetail(decodeURIComponent(merchantId));
    if (!detail) {
      return NextResponse.json({ error: 'Merchant not found' }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to load merchant';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ merchantId: string }> }
) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { merchantId } = await context.params;
  const decodedId = decodeURIComponent(merchantId);

  try {
    const body = (await req.json().catch(() => ({}))) as {
      action?: 'extend_trial' | 'activate_plan' | 'cancel_subscription' | 'expire_now';
      planId?: 'monthly' | 'quarterly' | 'annual';
    };

    if (
      !body.action ||
      !['extend_trial', 'activate_plan', 'cancel_subscription', 'expire_now'].includes(
        body.action
      )
    ) {
      return NextResponse.json({ error: 'Invalid admin action' }, { status: 400 });
    }

    await performMerchantAdminAction({
      merchantId: decodedId,
      action: body.action,
      planId: body.planId,
    });

    const updated = await getAdminMerchantDetail(decodedId);
    return NextResponse.json({ ok: true, detail: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to update subscription';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
