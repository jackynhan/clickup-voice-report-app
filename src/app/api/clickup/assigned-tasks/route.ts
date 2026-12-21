import { NextRequest, NextResponse } from 'next/server';
import { fetchAssignedClickUpTasks } from '@/services/clickupReadService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams.get('search') ?? undefined;
  const technicianKey =
    request.nextUrl.searchParams.get('technician') ?? undefined;
  const userIdOverride =
    request.nextUrl.searchParams.get('userId') ?? undefined;

  const result = await fetchAssignedClickUpTasks({
    technicianKey,
    userIdOverride,
    search,
  });

  return NextResponse.json(result, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
