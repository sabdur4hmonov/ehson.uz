import { api, maybe, session } from '../../../lib/api';

const maxBytes = 10 * 1024 * 1024;

function previewType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value))
    return 'image/png';
  if ([37, 80, 68, 70, 45].every((value, i) => bytes[i] === value))
    return 'application/pdf';
  return 'application/octet-stream';
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const staff = await session();
  if (!staff) return new Response(null, { status: 401 });
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const report = query.get('kind') === 'report';
  if (report && !staff.actor.roles.includes('ADMIN'))
    return new Response(null, { status: 403 });
  const safeId = encodeURIComponent(id);
  const path = report
    ? '/reports/' + safeId + '/review-attachment'
    : '/verification/documents/' + safeId;
  const file = await maybe(api<{ url: string }>(path, { token: staff.token }));
  if (!file) return new Response(null, { status: 404 });

  const signed = await maybe(
    fetch(file.url, {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    }),
  );
  if (!signed?.ok)
    return new Response(null, { status: signed?.status === 404 ? 404 : 502 });
  const size = Number(signed.headers.get('content-length'));
  if (!Number.isInteger(size) || size <= 0 || size > maxBytes)
    return new Response(null, { status: 413 });
  const buffer = await maybe(signed.arrayBuffer());
  if (!buffer || buffer.byteLength !== size)
    return new Response(null, { status: 502 });
  const type = previewType(new Uint8Array(buffer));
  const disposition =
    type === 'application/octet-stream' || query.has('download')
      ? 'attachment'
      : 'inline';
  return new Response(buffer, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': disposition,
      'Content-Length': String(size),
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    },
  });
}
