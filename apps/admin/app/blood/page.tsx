import { api, maybe, requireStaff } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { Form } from '../forms';
import { Empty, messages, timestamp } from '../ui';
import { activateBloodHospital, verifyBloodHospital } from './actions';

type Workspace = {
  clinics: { id: string; name: string }[];
  hospitals: {
    id: string;
    active: boolean;
    verifiedAt: string;
    locationName: string;
    payee: { name: string };
  }[];
};

export default async function BloodHospitalsPage() {
  const [{ token }, locale] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
  ]);
  const text = t(locale);
  const feedback = messages(text);
  const workspace = await maybe(api<Workspace>('/blood/staff', { token }));
  return (
    <>
      <h1>{text('blood')}</h1>
      {!workspace && <Empty loaded={false} text={text} />}
      {workspace && (
        <>
          {workspace.clinics.length ? (
            <section className="panel">
              <Form action={verifyBloodHospital} labels={feedback}>
                <label>
                  {text('bloodClinic')}
                  <select name="payeeId" required>
                    {workspace.clinics.map((clinic) => (
                      <option key={clinic.id} value={clinic.id}>
                        {clinic.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {text('bloodLocationName')}
                  <input
                    name="locationName"
                    minLength={4}
                    maxLength={160}
                    required
                  />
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
                  <input type="checkbox" name="verified" required />
                  {text('bloodLicenseVerified')}
                </label>
                <button className="primary">{text('verify')}</button>
              </Form>
            </section>
          ) : (
            <p>{text('bloodNoClinics')}</p>
          )}
          {workspace.hospitals.map((hospital) => (
            <article key={hospital.id} className="panel">
              <h2>{hospital.payee.name}</h2>
              <p>
                {hospital.locationName} ·{' '}
                {timestamp(hospital.verifiedAt, locale)}
              </p>
              <Form
                action={activateBloodHospital.bind(
                  null,
                  hospital.id,
                  !hospital.active,
                )}
                labels={feedback}
              >
                <button>
                  {text(hospital.active ? 'bloodPause' : 'bloodAllow')}
                </button>
              </Form>
            </article>
          ))}
        </>
      )}
    </>
  );
}
