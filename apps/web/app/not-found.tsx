import Link from 'next/link';
import { t, webLocale } from '../lib/i18n';

export default async function NotFound() {
  const copy = t(await webLocale());
  return (
    <div className="shell section">
      <h1>{copy('notFound')}</h1>
      <Link className="button" href="/">
        {copy('home')}
      </Link>
    </div>
  );
}
