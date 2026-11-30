import { notFound } from 'next/navigation';
import { ApiError, api, maybe, requireStaff } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { Form } from '../forms';
import { Empty, messages } from '../ui';
import { reviewSos } from './actions';

const reasons = {
  FALSE_ALERT: 'sosFalseAlert',
  HARASSMENT: 'sosHarassment',
  UNSAFE_RESPONSE: 'sosUnsafeResponse',
} as const;

type Report = {
  id: string;
  targetId: string;
  reason: keyof typeof reasons;
  createdAt: string;
  canResolve: boolean;
  alert: { id: string };
};

type Volunteer = {
  id: string;
  name: string;
  region: string;
  womenEligible: boolean;
  canReview: boolean;
};

export default async function SosModeration() {
  const [{ token }, locale, pilot] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
    maybe(api<{ enabled: boolean }>('/sos/config')),
  ]);
  if (!pilot?.enabled) notFound();
  const text = t(locale);
  const labels = messages(text);
  const dates = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Tashkent',
  });
  const queues = await Promise.all([
    api<Report[]>('/sos/abuse', { token }),
    api<Volunteer[]>('/sos/volunteers', { token }),
  ]).catch((error: unknown) =>
    error instanceof ApiError ? error : new ApiError(500),
  );
  if (queues instanceof ApiError)
    return <p>{text(queues.status === 403 ? 'sosUnverified' : 'failed')}</p>;

  const [reports, volunteers] = queues;
  return (
    <>
      <h1>{text('sos')}</h1>
      <section>
        <h2>{text('sosAbuse')}</h2>
        {!reports.length && <Empty loaded text={text} />}
        {reports.map((report) => (
          <article key={report.id} className="panel">
            <h3>{text(reasons[report.reason])}</h3>
            <p>{dates.format(new Date(report.createdAt))}</p>
            <p>
              <code>{report.alert.id}</code>
            </p>
            <p>
              <code>{report.targetId}</code>
            </p>
            {report.canResolve && (
              <Form
                action={reviewSos.bind(null, 'report', report.id)}
                labels={labels}
              >
                <label>
                  <input name="reviewed" type="checkbox" required />
                  {text('sosConfirmReview')}
                </label>
                <button name="decision" value="approve">
                  {text('sosApproveBan')}
                </button>
                <button name="decision" value="reject">
                  {text('sosDismiss')}
                </button>
              </Form>
            )}
          </article>
        ))}
      </section>
      <section>
        <h2>{text('sosVolunteers')}</h2>
        {!volunteers.length && <Empty loaded text={text} />}
        {volunteers.map((volunteer) => (
          <article key={volunteer.id} className="panel">
            <h3>{volunteer.name}</h3>
            <p>
              {volunteer.region} · <code>{volunteer.id}</code>
            </p>
            {volunteer.canReview && (
              <Form
                action={reviewSos.bind(null, 'volunteer', volunteer.id)}
                labels={labels}
              >
                <button
                  name="decision"
                  value={volunteer.womenEligible ? 'reject' : 'approve'}
                >
                  {text(
                    volunteer.womenEligible
                      ? 'sosRevokeEligibility'
                      : 'sosGrantEligibility',
                  )}
                </button>
              </Form>
            )}
          </article>
        ))}
      </section>
    </>
  );
}
