import { locales } from '@ehson/shared';
import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  const form = await request.formData();
  const tag = locales.find((locale) => form.get('lang') === locale);
  const target = String(form.get('target') ?? '/');
  const origin = new URL(request.url).origin;
  const destination = new URL(target, origin);
  const response = NextResponse.redirect(
    destination.origin === origin ? destination : new URL('/', origin),
    303,
  );
  if (tag)
    response.cookies.set('ehson_locale', tag, {
      sameSite: 'lax',
      httpOnly: true,
      path: '/',
      maxAge: 31_536_000,
    });
  return response;
}
