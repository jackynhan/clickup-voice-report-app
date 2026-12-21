import { NextRequest, NextResponse } from 'next/server';
import { fetchAssignedClickUpTasks } from '@/services/clickupReadService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams.get('search') ?? undefined;
  const technicianKey =
    request.nextUrl.searchParams.get('technician') ?? undefined;

  const result = await fetchAssignedClickUpTasks({
    technicianKey,
    search,
  });

  return NextResponse.json(result, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
