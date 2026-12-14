import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { Pool } from 'pg';

let reqPool: Pool | null = null;

function getOptionalPool(): Pool | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!reqPool) {
    reqPool = new Pool({
      connectionString: url,
      max: 3,
      ssl: url.includes('sslmode=disable') ? false : { rejectUnauthorized: false },
    });
  }
  return reqPool;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      phone?: string;
      vpa?: string;
      scope?: string;
      reason?: string;
    };

    const digits = String(body.phone || '').replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(digits)) {
      return NextResponse.json(
        { error: 'Enter your registered 10-digit Indian mobile number.' },
        { status: 400 }
      );
    }

    const normalizedPhone = `+91${digits}`;
    const cleanVpa = String(body.vpa || '').trim().toLowerCase();
    if (cleanVpa && !cleanVpa.includes('@')) {
      return NextResponse.json(
        { error: 'Enter a valid Shop UPI ID (e.g. name@okaxis) or leave it blank.' },
        { status: 400 }
      );
    }

    const scope =
      body.scope === 'transactions_only' ? 'transactions_only' : 'full_account';
    const reason = String(body.reason || '').trim().slice(0, 400);
    const requestId = `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const pool = getOptionalPool();
    if (pool) {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS account_deletion_requests (
          id TEXT PRIMARY KEY,
          phone TEXT NOT NULL,
          vpa TEXT,
          scope TEXT NOT NULL,
          reason TEXT,
          status TEXT NOT NULL DEFAULT 'PENDING',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await pool.query(
        `INSERT INTO account_deletion_requests (id, phone, vpa, scope, reason, status)
         VALUES ($1, $2, $3, $4, $5, 'PENDING')`,
        [requestId, normalizedPhone, cleanVpa || null, scope, reason || null]
      );
    }

    return NextResponse.json({
      ok: true,
      requestId,
      recordedInDatabase: Boolean(pool),
      message:
        'Deletion request logged. Verified requests are permanently processed within 7 business days.',
    });
  } catch {
    return NextResponse.json(
      { error: 'Could not submit deletion request. Please email support directly.' },
      { status: 500 }
    );
  }
}
