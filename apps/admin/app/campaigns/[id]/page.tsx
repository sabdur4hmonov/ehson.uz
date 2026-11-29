import { notFound } from 'next/navigation';
import {
  registryStatuses,
  type CampaignState,
  type Category,
  type RegistryStatus,
} from '@ehson/shared';
import { ApiError, api, maybe, requireStaff } from '../../../lib/api';
import { adminLocale, t } from '../../../lib/i18n';
import { reviewAction } from '../../actions';
import { Form } from '../../forms';
import { Empty, messages } from '../../ui';

type Campaign = {
  title: string;
  purpose: string;
  category: Category;
  state: CampaignState;
  suspendedFrom: CampaignState | null;
  registryStatus: RegistryStatus | null;
  zakatEligible: boolean;
  payeeId: string | null;
  announcedAt: string | null;
  steps: { step: number; result: boolean; note: string | null }[];
  documents: { id: string; type: string; verified: boolean }[];
  commission: {
    total: number;
    yes: number;
    hasAdvisor: boolean;
    approved: boolean;
  };
};
type Report = {
  id: string;
  type: 'RECEIPT' | 'PHOTO' | 'OUTCOME';
  text: string;
  publishedAt: string | null;
  hasAttachment: boolean;
};
const next: Partial<Record<CampaignState, CampaignState[]>> = {
  DRAFT: ['REJECTED'],
  SUBMITTED: ['AUTO_CHECKED', 'REJECTED'],
  AUTO_CHECKED: ['REGISTRY_CHECKED', 'DOCS_VERIFIED', 'REJECTED'],
  REGISTRY_CHECKED: ['DOCS_VERIFIED', 'REJECTED'],
  DOCS_VERIFIED: ['FIELD_VERIFIED', 'REJECTED'],
  FIELD_VERIFIED: ['APPROVED', 'REJECTED'],
  APPROVED: ['ANNOUNCED'],
  ANNOUNCED: ['SUSPENDED'],
  COLLECTING: ['SUSPENDED'],
  FUNDED: ['CLOSED'],
  EXPIRED: ['CLOSED'],
};
const stepByState: Partial<Record<CampaignState, number[]>> = {
  SUBMITTED: [1],
  AUTO_CHECKED: [2, 3],
  REGISTRY_CHECKED: [3],
  DOCS_VERIFIED: [4],
};

export default async function Review({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, { actor, token }, locale] = await Promise.all([
    params,
    requireStaff(),
    adminLocale(),
  ]);
  const path = encodeURIComponent(id);
  const text = t(locale);
  const feedback = messages(text);
  let campaign: Campaign;
  try {
    campaign = await api<Campaign>('/verification/' + path, { token });
  } catch (error) {
    if (error instanceof ApiError && [400, 404].includes(error.status))
      notFound();
    return (
      <>
        <h1>{text('review')}</h1>
        <Empty loaded={false} text={text} />
      </>
    );
  }
  const admin = actor.roles.includes('ADMIN');
  const advisor = actor.roles.includes('RELIGIOUS_ADVISOR');
  const canVote = advisor || actor.roles.includes('COMMISSION');
  const isReportable = ['CLOSED', 'REPORTED'].includes(campaign.state);
  const canAssignPayee =
    admin && !campaign.announcedAt && campaign.state !== 'REJECTED';
  const [reports, payees] = await Promise.all([
    admin && isReportable
      ? maybe(api<Report[]>('/reports/campaign/' + path + '/review', { token }))
      : Promise.resolve(null),
    canAssignPayee
      ? maybe(
          api<
            {
              id: string;
              name: string;
              type: 'CLINIC' | 'VENDOR' | 'UNIVERSITY' | 'BENEFICIARY';
            }[]
          >('/payees', { token }),
        )
      : Promise.resolve(null),
  ]);
  const eligiblePayees = payees?.filter(
    (payee) => campaign.category !== 'STUDENT_CONTRACT' || payee.type === 'UNIVERSITY',
  );
  const adminMoves: CampaignState[] = ['ANNOUNCED', 'SUSPENDED', 'CLOSED'];
  const moves = (next[campaign.state] ?? []).filter(
    (state) => admin || !adminMoves.includes(state),
  );
  if (admin && campaign.state === 'SUSPENDED' && campaign.suspendedFrom)
    moves.push(campaign.suspendedFrom);
  const steps = stepByState[campaign.state] ?? [];
  const checkable = ['SUBMITTED', 'AUTO_CHECKED', 'REGISTRY_CHECKED'].includes(
    campaign.state,
  );
  return (
    <>
      <p className="muted">{text('review')}</p>
      <h1>{campaign.title}</h1>
      <div className="panel">
        <strong>{text(campaign.state)}</strong>
        <p className="whitespace-pre-line mt-2">{campaign.purpose}</p>
        <p className="muted mt-2">{id}</p>
        {campaign.registryStatus && (
          <p>
            {text('registry')} · {text(campaign.registryStatus)}
          </p>
        )}
        {canAssignPayee && eligiblePayees?.length ? (
          <div className="mt-3">
            <Form
              action={reviewAction.bind(null, 'assignPayee', id)}
              labels={feedback}
            >
              <label>
                {text('payees')}
                <select
                  name="payeeId"
                  defaultValue={campaign.payeeId ?? ''}
                  required
                >
                  <option value="">—</option>
                  {eligiblePayees.map((payee) => (
                    <option key={payee.id} value={payee.id}>
                      {payee.name} · {text(payee.type)}
                    </option>
                  ))}
                </select>
              </label>
              <button>{text('update')}</button>
            </Form>
          </div>
        ) : null}
        {moves.length > 0 && (
          <div className="mt-3">
            <Form
              action={reviewAction.bind(null, 'transition', id)}
              labels={feedback}
            >
              <label>
                {text('state')}
                <select name="to">
                  {moves.map((state) => (
                    <option key={state} value={state}>
                      {text(state)}
                    </option>
                  ))}
                </select>
              </label>
              {campaign.state === 'AUTO_CHECKED' && (
                <label>
                  {text('registry')}
                  <select name="registryStatus">
                    <option value="">—</option>
                    {registryStatuses.map((status) => (
                      <option value={status} key={status}>
                        {text(status)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {text('reason')}
                <input name="reason" maxLength={500} />
              </label>
              <button className="primary">{text('move')}</button>
            </Form>
          </div>
        )}
      </div>
      <section className="panel">
        <h2>{text('documents')}</h2>
        {campaign.documents.length === 0 && <Empty loaded text={text} />}
        <ul className="space-y-2 mb-3">
          {campaign.documents.map((document) => (
            <li key={document.id} className="flex gap-3 flex-wrap items-center">
              <a
                href={`/document/${document.id}`}
                className="underline"
                target="_blank"
                rel="noreferrer"
              >
                {document.type === 'UNIVERSITY_CONTRACT' ? text('UNIVERSITY_CONTRACT') : document.type}
              </a>
              {document.verified && <span>{text('verified')}</span>}
              {checkable && (
                <Form
                  action={reviewAction.bind(
                    null,
                    'documentVerify',
                    document.id,
                  )}
                  labels={feedback}
                >
                  <input
                    type="hidden"
                    name="verified"
                    value={String(!document.verified)}
                  />
                  <button>
                    {text(document.verified ? 'revoke' : 'verify')}
                  </button>
                </Form>
              )}
            </li>
          ))}
        </ul>
        {checkable && (
          <Form
            action={reviewAction.bind(null, 'document', id)}
            labels={feedback}
          >
            <label>
              {text('type')}
              <input name="type" required maxLength={80} />
            </label>
            <label>
              {text('file')}
              <input
                type="file"
                name="file"
                accept="application/pdf,image/png,image/jpeg"
                required
              />
            </label>
            <button className="primary">{text('upload')}</button>
          </Form>
        )}
      </section>
      <section className="panel">
        <h2>{text('steps')}</h2>
        <ol className="grid gap-2 mb-3">
          {Array.from({ length: 5 }, (_, index) => {
            const step = campaign.steps.find((item) => item.step === index + 1);
            return (
              <li key={index}>
                {text('step')} {index + 1} ·{' '}
                {step?.result ? text('passed') : '—'} {step?.note}
              </li>
            );
          })}
        </ol>
        {steps.length > 0 && (
          <Form action={reviewAction.bind(null, 'step', id)} labels={feedback}>
            <label>
              {text('step')}
              <select name="step">
                {steps.map((step) => (
                  <option key={step}>{step}</option>
                ))}
              </select>
            </label>
            <label>
              {text('passed')}
              <input name="result" type="checkbox" defaultChecked />
            </label>
            <label>
              {text('note')}
              <input name="note" maxLength={500} />
            </label>
            {steps.includes(4) && (
              <>
                <label>
                  {text('lat')}
                  <input name="lat" inputMode="decimal" />
                </label>
                <label>
                  {text('lng')}
                  <input name="lng" inputMode="decimal" />
                </label>
              </>
            )}
            <button className="primary">{text('update')}</button>
          </Form>
        )}
      </section>
      <section className="panel">
        <h2>{text('vote')}</h2>
        <p>{text('approvalRule')}</p>
        <p className="mt-2">
          {text('votes')} {campaign.commission.total} · {text('yes')}{' '}
          {campaign.commission.yes} · {text('advisor')}{' '}
          {text(campaign.commission.hasAdvisor ? 'yes' : 'no')}
        </p>
        <p className="font-semibold">
          {text(
            campaign.commission.approved ? 'approvalReady' : 'approvalPending',
          )}
        </p>
        {campaign.state === 'FIELD_VERIFIED' && canVote && (
          <div className="mt-3">
            <Form
              action={reviewAction.bind(null, 'vote', id)}
              labels={feedback}
            >
              <label>
                {text('vote')}
                <select name="approved">
                  <option value="true">{text('yes')}</option>
                  <option value="false">{text('no')}</option>
                </select>
              </label>
              <button>{text('update')}</button>
            </Form>
          </div>
        )}
        {advisor && ['FIELD_VERIFIED', 'APPROVED'].includes(campaign.state) && (
          <div className="mt-3">
            <Form
              action={reviewAction.bind(null, 'eligibility', id)}
              labels={feedback}
            >
              <label>
                {text('zakatEligible')}
                <input
                  type="checkbox"
                  name="zakatEligible"
                  defaultChecked={campaign.zakatEligible}
                />
              </label>
              <button>{text('update')}</button>
            </Form>
          </div>
        )}
      </section>
      {admin && isReportable && (
        <section className="panel">
          <h2>{text('reports')}</h2>
          {reports?.length ? (
            <ul className="space-y-3 mb-4">
              {reports.map((report) => (
                <li key={report.id}>
                  <strong>
                    {text(report.type)} ·{' '}
                    {text(report.publishedAt ? 'published' : 'draft')}
                  </strong>
                  <p>{report.text}</p>
                  {report.hasAttachment && (
                    <a
                      href={`/document/${report.id}?kind=report`}
                      className="underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      {text('file')}
                    </a>
                  )}
                  {!report.publishedAt && (
                    <Form
                      action={reviewAction.bind(
                        null,
                        'reportPublish',
                        report.id,
                      )}
                      labels={feedback}
                    >
                      <button>{text('publish')}</button>
                    </Form>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty loaded={Boolean(reports)} text={text} />
          )}
          <Form
            action={reviewAction.bind(null, 'report', id)}
            labels={feedback}
          >
            <label>
              {text('type')}
              <select name="type">
                {(['OUTCOME', 'RECEIPT', 'PHOTO'] as const).map((type) => (
                  <option key={type} value={type}>
                    {text(type)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {text('reportText')}
              <textarea name="text" required maxLength={4000} />
            </label>
            <label>
              {text('file')}
              <input
                type="file"
                name="file"
                accept="application/pdf,image/png,image/jpeg"
              />
            </label>
            <button className="primary">{text('create')}</button>
          </Form>
        </section>
      )}
    </>
  );
}
