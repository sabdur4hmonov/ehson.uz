import type { Locale } from '@ehson/shared';
import type { Translate } from '../lib/i18n';

export function messages(text: Translate) {
  return {
    failed: text('failed'),
    saved: text('saved'),
    otpSent: text('otpSent'),
    onlyRoles: text('onlyRoles'),
  };
}

export function timestamp(value: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Tashkent',
  }).format(new Date(value));
}
export function Empty({ loaded, text }: { loaded: boolean; text: Translate }) {
  return <p className="muted">{text(loaded ? 'empty' : 'failed')}</p>;
}
