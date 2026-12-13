import { NextResponse } from 'next/server';
import { pineWorkerCall } from '@/server/pine-worker';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const response = await pineWorkerCall<{ items: unknown[] }>('builtins');
    return NextResponse.json(response.items, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Pine engine unavailable' }, { status: 503 });
  }
}
