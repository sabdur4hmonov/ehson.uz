import { api, maybe, type Totals } from '../../lib/api';
import { t, webLocale } from '../../lib/i18n';
import { TotalsCards } from '../ui';

export default async function Transparency() {
  const [locale, totals] = await Promise.all([
    webLocale(),
    maybe(api<Totals>('/transparency')),
  ]);
  return (
    <section className="shell section">
      <h1>{t(locale)('transparency')}</h1>
      <TotalsCards totals={totals} locale={locale} />
    </section>
  );
}
