import Link from 'next/link';
import { formatMoney } from '@ehson/shared';
import { api, maybe, requireStaff } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { reviewAction } from '../actions';
import { Form } from '../forms';
import { Empty, messages } from '../ui';
type Payout = {
  id: string;
  campaignId: string;
  campaign: { title: string };
  payee: { name: string; type: 'CLINIC' | 'VENDOR' | 'UNIVERSITY' | 'BENEFICIARY' };
  amountTiyin: string;
  zakatTiyin: string;
  status: 'PENDING' | 'APPROVED' | 'SENT';
  firstAdminId: string | null;
  secondAdminId: string | null;
};

export default async function Payouts() {
  const [{ token, actor }, locale] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
  ]);
  const text = t(locale);
  const feedback = messages(text);
  const results = await maybe(api<Payout[]>('/payouts', { token }));
  return (
    <>
      <h1>{text('payouts')}</h1>
      <Form
        action={reviewAction.bind(null, 'payout', '')}
        labels={feedback}
        className="forms panel"
      >
        <label>
          {text('campaignId')}
          <input name="campaignId" required />
        </label>
        <label>
          {text('amount')}
          <input
            name="amount"
            inputMode="numeric"
            required
            pattern="[0-9]{1,16}"
          />
        </label>
        <label>
          {text('zakatAmount')}
          <input
            name="zakat"
            inputMode="numeric"
            defaultValue="0"
            pattern="[0-9]{1,16}"
          />
        </label>
        <button className="primary">{text('create')}</button>
      </Form>
      {results?.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {(
                  [
                    'title',
                    'payees',
                    'amount',
                    'state',
                    'approvals',
                    'event',
                  ] as const
                ).map((key) => (
                  <th key={key}>{text(key)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {results.map((payout) => (
                <tr key={payout.id}>
                  <td>
                    <Link href={`/campaigns/${payout.campaignId}`}>
                      {payout.campaign.title}
                    </Link>
                  </td>
                  <td>
                    {payout.payee.name} · {text(payout.payee.type)}
                  </td>
                  <td>
                    {formatMoney(BigInt(payout.amountTiyin), locale)}
                    <br />
                    {text('zakat')} ·{' '}
                    {formatMoney(BigInt(payout.zakatTiyin), locale)}
                  </td>
                  <td>{text(payout.status)}</td>
                  <td>
                    {Number(Boolean(payout.firstAdminId)) +
                      Number(Boolean(payout.secondAdminId))}
                    /2
                  </td>
                  <td>
                    {payout.status === 'PENDING' &&
                      payout.firstAdminId !== actor.id && (
                        <Form
                          action={reviewAction.bind(
                            null,
                            'payoutApprove',
                            payout.id,
                          )}
                          labels={feedback}
                        >
                          <button>{text('approve')}</button>
                        </Form>
                      )}
                    {payout.status === 'APPROVED' && (
                      <Form
                        action={reviewAction.bind(
                          null,
                          'payoutSent',
                          payout.id,
                        )}
                        labels={feedback}
                      >
                        <button>{text('sent')}</button>
                      </Form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty loaded={Boolean(results)} text={text} />
      )}
    </>
  );
}
