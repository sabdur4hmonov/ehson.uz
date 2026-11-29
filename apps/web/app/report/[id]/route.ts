import { NextResponse } from 'next/server';
import { api, maybe } from '../../../lib/api';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const file = await maybe(
    api<{ url: string }>('/reports/' + encodeURIComponent(id) + '/attachment'),
  );
  if (!file) return new Response(null, { status: 404 });
  return NextResponse.redirect(file.url, {
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
