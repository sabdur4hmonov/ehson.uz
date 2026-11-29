'use client';

import { useActionState, useState, type ReactNode } from 'react';
import { login, otp, type Result } from './actions';

type ResultLabels = Record<NonNullable<Result['state']>, string>;
export function Form({
  action,
  labels,
  children,
  className = 'forms',
}: {
  action: (state: Result, data: FormData) => Promise<Result>;
  labels: ResultLabels;
  children: ReactNode;
  className?: string;
}) {
  const [result, dispatch, pending] = useActionState(action, {} as Result);
  return (
    <form className={className} action={dispatch}>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      {result.state && (
        <p
          role={
            result.state === 'failed' || result.state === 'onlyRoles'
              ? 'alert'
              : 'status'
          }
          className={result.state === 'failed' ? 'error' : 'muted'}
        >
          {labels[result.state]}
        </p>
      )}
    </form>
  );
}

export function LoginForms({
  labels,
}: {
  labels: ResultLabels & {
    phone: string;
    code: string;
    login: string;
    requestOtp: string;
  };
}) {
  const [phone, setPhone] = useState('');
  const [otpResult, requestOtp, pending] = useActionState(otp, {} as Result);
  const [loginResult, signIn, signingIn] = useActionState(login, {} as Result);
  return (
    <form className="forms panel">
      <label className="w-full">
        {labels.phone}
        <input
          name="phone"
          type="tel"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          pattern="\+998[0-9]{9}"
          placeholder="+998"
          required
        />
      </label>
      <button
        formAction={requestOtp}
        formNoValidate
        disabled={pending || signingIn}
      >
        {labels.requestOtp}
      </button>
      <label className="w-full">
        {labels.code}
        <input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
        />
      </label>
      <button
        className="primary"
        formAction={signIn}
        disabled={pending || signingIn}
      >
        {labels.login}
      </button>
      {otpResult.state && (
        <p role="status" className="w-full">
          {labels[otpResult.state]}
        </p>
      )}
      {loginResult.state && (
        <p role="alert" className="w-full error">
          {labels[loginResult.state]}
        </p>
      )}
    </form>
  );
}
