import { api, maybe, requireStaff } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { Form } from '../forms';
import { Empty, messages } from '../ui';
import { createHashar, moderateHashar } from './actions';

const skillLabels = [
  'hasharFieldVisit',
  'hasharFirstAid',
  'hasharLogistics',
  'hasharEventSupport',
] as const;
const skills = ['FIELD_VISIT', 'FIRST_AID', 'LOGISTICS', 'EVENT_SUPPORT'];
const statuses = {
  DRAFT: 'DRAFT',
  PUBLISHED: 'hasharPublished',
  REJECTED: 'REJECTED',
  CANCELLED: 'hasharCancelled',
} as const;
type Item = {
  id: string;
  title: string;
  organizerName: string;
  locationName: string;
  description: string;
  latitude: number;
  longitude: number;
  requiredSkills: string[];
  startsAt: string;
  endsAt: string;
  slots: number;
  moderationAllowed: boolean;
  status: keyof typeof statuses;
  _count: { attendance: number };
};

export default async function HasharModeration() {
  const [{ token }, locale] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
  ]);
  const text = t(locale);
  const labels = messages(text);
  const activities = await maybe(api<Item[]>('/hashar/staff', { token }));
  const dates = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Tashkent',
  });
  const now = Date.now();
  return (
    <>
      <h1>{text('hashar')}</h1>
      <details className="panel">
        <summary>{text('hasharCreate')}</summary>
        <Form action={createHashar} labels={labels}>
          <label>
            {text('title')}
            <input name="title" minLength={3} maxLength={140} required />
          </label>
          <label>
            {text('hasharOrganizer')}
            <input
              name="organizerName"
              minLength={2}
              maxLength={120}
              required
            />
          </label>
          <label>
            {text('hasharLocation')}
            <input name="locationName" minLength={2} maxLength={120} required />
          </label>
          <label>
            {text('lat')}
            <input
              name="lat"
              type="number"
              min={-90}
              max={90}
              step="any"
              required
            />
          </label>
          <label>
            {text('lng')}
            <input
              name="lng"
              type="number"
              min={-180}
              max={180}
              step="any"
              required
            />
          </label>
          <label>
            {text('hasharStarts')}
            <input name="startsAt" type="datetime-local" required />
          </label>
          <label>
            {text('hasharEnds')}
            <input name="endsAt" type="datetime-local" required />
          </label>
          <label>
            {text('hasharSlots')}
            <input name="slots" type="number" min={1} max={500} required />
          </label>
          <label>
            {text('hasharDescription')}
            <textarea
              name="description"
              minLength={5}
              maxLength={1000}
              required
            />
          </label>
          {skillLabels.map((label, index) => (
            <label key={label}>
              <input name="skills" type="checkbox" value={skills[index]} />
              {text(label)}
            </label>
          ))}
          <button className="primary">{text('hasharCreate')}</button>
        </Form>
      </details>
      {activities?.length ? (
        activities.map((item) => {
          const canReview =
            item.moderationAllowed &&
            item.status === 'DRAFT' &&
            +new Date(item.startsAt) > now;
          const canCancel =
            item.moderationAllowed &&
            item.status === 'PUBLISHED' &&
            +new Date(item.endsAt) > now;
          return (
            <article className="panel" key={item.id}>
              <p className="muted">{text(statuses[item.status])}</p>
              <h2>{item.title}</h2>
              <p>
                {item.locationName} · {item.organizerName}
              </p>
              <p>{item.description}</p>
              <p className="muted">
                {item.latitude}, {item.longitude}
              </p>
              {item.requiredSkills.length > 0 && (
                <p>
                  {skillLabels
                    .filter((_, index) =>
                      item.requiredSkills.includes(skills[index]),
                    )
                    .map(text)
                    .join(', ')}
                </p>
              )}
              <p>
                {dates.format(new Date(item.startsAt))} ·{' '}
                {item._count.attendance}/{item.slots}{' '}
                {text('hasharSlots').toLowerCase()}
              </p>
              {(canReview || canCancel) && (
                <Form
                  labels={labels}
                  action={moderateHashar.bind(null, item.id)}
                >
                  {canReview && (
                    <>
                      <button
                        className="primary"
                        name="status"
                        value="PUBLISHED"
                      >
                        {text('publish')}
                      </button>
                      <button name="status" value="REJECTED">
                        {text('hasharReject')}
                      </button>
                    </>
                  )}
                  {canCancel && (
                    <button name="status" value="CANCELLED">
                      {text('hasharCancel')}
                    </button>
                  )}
                </Form>
              )}
            </article>
          );
        })
      ) : (
        <Empty loaded={activities !== null} text={text} />
      )}
    </>
  );
}
