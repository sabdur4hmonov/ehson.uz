import { nisabModes } from '@ehson/shared';
import { t, webLocale } from '../../lib/i18n';
import { ZakatForm } from '../forms';

export default async function Zakat() {
  const locale = await webLocale();
  const copy = t(locale);
  const fields = [
    'cash',
    'bank',
    'gold',
    'silver',
    'goods',
    'receivables',
    'debts',
  ] as const;
  return (
    <section className="shell section">
      <h1>{copy('zakatTitle')}</h1>
      <p className="muted mb-4">{copy('hanafi')}</p>
      <ZakatForm
        locale={locale}
        labels={{
          fields: fields.map((key) => ({ key, label: copy(key) })),
          modes: nisabModes.map((key) => ({ key, label: copy(key) })),
          mode: copy('nisab'),
          nisab: copy('nisab'),
          mock: copy('mock'),
          wealth: copy('wealth'),
          due: copy('due'),
          invalid: copy('invalid'),
          failed: copy('failed'),
          submit: copy('calculate'),
        }}
      />
    </section>
  );
}
