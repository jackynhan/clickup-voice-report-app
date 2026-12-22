import { NextRequest, NextResponse } from 'next/server';
import { resolveClickUpToken } from '@/lib/clickupAuth';
import { fetchAssignedClickUpTasks } from '@/services/clickupReadService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const search = request.nextUrl.searchParams.get('search') ?? undefined;
  const technicianKey =
    request.nextUrl.searchParams.get('technician') ?? undefined;
  const userIdOverride =
    request.nextUrl.searchParams.get('userId') ?? undefined;
  const includeClosed =
    request.nextUrl.searchParams.get('includeClosed') === 'true';
  const includeDebug = request.nextUrl.searchParams.get('debug') === '1';
  const apiTokenOverride = resolveClickUpToken(request);

  const result = await fetchAssignedClickUpTasks({
    technicianKey,
    userIdOverride,
    apiTokenOverride,
    search,
    includeClosed,
    includeDebug,
  });

  return NextResponse.json(result, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    },
  });
}
