import Link from 'next/link';
import { formatMoney } from '@ehson/shared';
import { api, maybe, requireStaff } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { Form } from '../forms';
import { Empty, messages } from '../ui';
import { updateBakery } from './actions';

type Partner = { name: string };
type Campaign = { id: string; title: string };
type Payout = {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'SENT';
  amountTiyin: string;
};
type Workspace = {
  campaigns: (Campaign & { payee: Partner })[];
  offers: {
    id: string;
    itemName: string;
    unitPriceTiyin: string;
    active: boolean;
    payee: Partner;
    campaign: Campaign & { state: string };
    settlements: { month: string; redeemedCount: number; payout: Payout }[];
  }[];
};

export default async function BakeryPage() {
  const [{ token }, locale] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
  ]);
  const text = t(locale);
  const labels = messages(text);
  const workspace = await maybe(api<Workspace>('/bakery/staff', { token }));
  const tashkent = new Date(Date.now() + 5 * 60 * 60_000);
  const previous = new Date(
    Date.UTC(tashkent.getUTCFullYear(), tashkent.getUTCMonth() - 1, 1),
  )
    .toISOString()
    .slice(0, 7);
  return (
    <>
      <h1>{text('bakery')}</h1>
      {!workspace && <Empty loaded={false} text={text} />}
      {workspace && (
        <>
          {workspace.campaigns.length ? (
            <div className="panel">
              <Form
                action={updateBakery.bind(null, 'create', '')}
                labels={labels}
              >
                <label>
                  {text('bakeryOfferCampaign')}
                  <select name="campaignId" required>
                    {workspace.campaigns.map((campaign) => (
                      <option key={campaign.id} value={campaign.id}>
                        {campaign.title} · {campaign.payee.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {text('bakeryItem')}
                  <input
                    name="itemName"
                    minLength={2}
                    maxLength={100}
                    required
                  />
                </label>
                <label>
                  {text('bakeryUnitPrice')}
                  <input
                    name="unitPrice"
                    inputMode="decimal"
                    maxLength={18}
                    required
                  />
                </label>
                <button className="primary">{text('create')}</button>
              </Form>
            </div>
          ) : (
            <p>{text('bakeryNoCampaigns')}</p>
          )}
          {workspace.offers.map((offer) => (
            <article key={offer.id} className="panel">
              <h2>{offer.itemName}</h2>
              <p>
                {offer.payee.name} · {offer.campaign.title} ·{' '}
                {formatMoney(BigInt(offer.unitPriceTiyin), locale)}
              </p>
              <Form
                action={updateBakery.bind(
                  null,
                  offer.active ? 'pause' : 'activate',
                  offer.id,
                )}
                labels={labels}
              >
                <button>
                  {text(offer.active ? 'bakeryPause' : 'bakeryResume')}
                </button>
              </Form>
              {['CLOSED', 'REPORTED'].includes(offer.campaign.state) && (
                <Form
                  action={updateBakery.bind(null, 'settle', offer.id)}
                  labels={labels}
                >
                  <label>
                    {text('bakeryMonth')}
                    <input
                      type="month"
                      name="month"
                      defaultValue={previous}
                      max={previous}
                      required
                    />
                  </label>
                  <button>{text('bakerySettle')}</button>
                </Form>
              )}
              {offer.settlements.map(({ month, redeemedCount, payout }) => (
                <p key={month}>
                  {month} · {text('bakeryRedeemed')} {redeemedCount} ·{' '}
                  {formatMoney(BigInt(payout.amountTiyin), locale)}
                  {' · '}
                  <Link href="/payouts">{text(payout.status)}</Link>
                </p>
              ))}
            </article>
          ))}
        </>
      )}
    </>
  );
}
