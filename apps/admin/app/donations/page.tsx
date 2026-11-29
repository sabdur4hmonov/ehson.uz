import Link from 'next/link';
import { formatMoney, type DonationType } from '@ehson/shared';
import { api, maybe, requireStaff } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { reviewAction } from '../actions';
import { Form } from '../forms';
import { Empty, messages } from '../ui';

type Resolution = {
  action: 'REFUND' | 'REALLOCATE';
  targetCampaignId: string | null;
  firstAdminId: string;
};
type Donation = {
  id: string;
  amountTiyin: string;
  type: DonationType;
  campaign: { id: string; title: string };
  resolution: Resolution | null;
};

export default async function UnallocatedDonations() {
  const [{ token, actor }, locale] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
  ]);
  const text = t(locale);
  const labels = messages(text);
  const donations = await maybe(api<Donation[]>('/donations/unallocated', { token }));
  return (
    <>
      <h1>{text('unallocated')}</h1>
      {donations?.length ? donations.map((donation) => {
        const resolution = donation.resolution;
        const canConfirm = resolution && resolution.firstAdminId !== actor.id;
        const action = reviewAction.bind(null, 'donationResolve', donation.id);
        return (
          <section className="panel" key={donation.id}>
            <h2><Link href={`/campaigns/${donation.campaign.id}`}>{donation.campaign.title}</Link></h2>
            <p>{formatMoney(BigInt(donation.amountTiyin), locale)} · {text(donation.type)}</p>
            <p>{text('approvals')} · {resolution ? '1/2' : '0/2'}</p>
            {canConfirm ? (
              <Form action={action} labels={labels}>
                <p>{text(resolution.action === 'REFUND' ? 'refund' : 'reallocate')}</p>
                <input type="hidden" name="action" value={resolution.action} />
                {resolution.targetCampaignId && (
                  <>
                    <Link href={`/campaigns/${resolution.targetCampaignId}`}>{resolution.targetCampaignId}</Link>
                    <input type="hidden" name="targetCampaignId" value={resolution.targetCampaignId} />
                  </>
                )}
                <button>{text('approve')}</button>
              </Form>
            ) : (
              <div className="forms">
                {resolution?.action !== 'REFUND' && (
                  <Form action={action} labels={labels}>
                    <input type="hidden" name="action" value="REFUND" />
                    <button>{text('refund')}</button>
                  </Form>
                )}
                <Form action={action} labels={labels}>
                  <input type="hidden" name="action" value="REALLOCATE" />
                  <label>{text('targetCampaign')}<input name="targetCampaignId" required defaultValue={resolution?.targetCampaignId ?? ''} /></label>
                  <button>{text('reallocate')}</button>
                </Form>
              </div>
            )}
          </section>
        );
      }) : <Empty loaded={Boolean(donations)} text={text} />}
    </>
  );
}
