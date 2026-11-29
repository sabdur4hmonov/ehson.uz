import { api, maybe, type Campaign } from '../../lib/api';
import { t, webLocale } from '../../lib/i18n';
import { CampaignCards } from '../ui';

export default async function TelegramFeed() {
  const [locale, campaigns, announcements] = await Promise.all([
    webLocale(),
    maybe(api<Campaign[]>('/campaigns')),
    maybe(api<Campaign[]>('/campaigns/announcements')),
  ]);
  const copy = t(locale);
  return (
    <section className="shell section">
      <h1>{copy('charity')}</h1>
      <CampaignCards locale={locale} items={campaigns} basePath="/tg" />
      {Boolean(announcements?.length) && (
        <section className="section">
          <h2>{copy('announced')}</h2>
          <CampaignCards locale={locale} items={announcements} basePath="/tg" />
        </section>
      )}
    </section>
  );
}
