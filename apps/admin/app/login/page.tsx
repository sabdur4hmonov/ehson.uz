import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cookieRefresh, session } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { renew } from '../actions';
import { LoginForms } from '../forms';
import { messages } from '../ui';

export default async function Login() {
  if (await session()) redirect('/');
  const text = t(await adminLocale());
  const available = (await cookies()).has(cookieRefresh);
  return (
    <>
      <h1>{text('login')}</h1>
      {available && (
        <form action={renew} className="mb-4">
          <button>{text('renew')}</button>
        </form>
      )}
      <LoginForms
        labels={{
          ...messages(text),
          phone: text('phone'),
          code: text('code'),
          login: text('login'),
          requestOtp: text('requestOtp'),
        }}
      />
    </>
  );
}
