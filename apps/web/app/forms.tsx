'use client';

import { useActionState } from 'react';
import { formatMoney, type Locale } from '@ehson/shared';
import {
  calculate,
  startDonation,
  startTelegramDonation,
  type FormResult,
} from './actions';

type ErrorLabels = { invalid: string; failed: string };
type DonationLabels = ErrorLabels & {
  amount: string;
  type: string;
  anonymous: string;
  submit: string;
  options: { key: string; label: string }[];
};

export function Donate({
  id,
  locale,
  labels,
  bakery,
  telegramInitData,
}: {
  id: string;
  locale: Locale;
  labels: DonationLabels;
  bakery?: {
    unitPriceTiyin: string;
    quantityLabel: string;
    unitPriceLabel: string;
  };
  telegramInitData?: string;
}) {
  const [response, action, pending] = useActionState(
    telegramInitData === undefined
      ? startDonation.bind(null, id, locale, bakery?.unitPriceTiyin)
      : startTelegramDonation.bind(
          null,
          id,
          locale,
          bakery?.unitPriceTiyin,
          telegramInitData,
        ),
    {} as FormResult,
  );
  return (
    <form action={action} className="forms grid items-end">
      {bakery ? (
        <label>
          {bakery.quantityLabel}
          <input
            name="quantity"
            type="number"
            min={1}
            max={999999}
            step={1}
            required
          />
          <span>
            {bakery.unitPriceLabel} ·{' '}
            {formatMoney(BigInt(bakery.unitPriceTiyin), locale)}
          </span>
        </label>
      ) : (
        <>
          <label>
            {labels.amount}
            <input name="amount" inputMode="decimal" required maxLength={19} />
          </label>
          <label>
            {labels.type}
            <select name="type">
              {labels.options.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label className="flex! min-h-11 items-center">
        <input type="checkbox" name="anonymous" defaultChecked />{' '}
        {labels.anonymous}
      </label>
      <button disabled={pending} className="button">
        {labels.submit}
      </button>
      {response.error && <p role="alert">{labels[response.error]}</p>}
    </form>
  );
}

type ZakatLabels = ErrorLabels & {
  submit: string;
  mode: string;
  mock: string;
  wealth: string;
  nisab: string;
  due: string;
  fields: { key: string; label: string }[];
  modes: { key: string; label: string }[];
};

export function ZakatForm({
  locale,
  labels,
}: {
  locale: Locale;
  labels: ZakatLabels;
}) {
  const [response, action, pending] = useActionState(
    calculate,
    {} as FormResult,
  );
  const data = response.data;
  const money = (value: string) => formatMoney(BigInt(value), locale);
  return (
    <>
      <form action={action} className="forms panel">
        <div className="grid">
          {labels.fields.map((field) => (
            <label key={field.key}>
              {field.label}
              <input
                name={field.key}
                inputMode="decimal"
                maxLength={19}
                placeholder="0"
              />
            </label>
          ))}
          <label>
            {labels.mode}
            <select name="mode" defaultValue="LOWER">
              {labels.modes.map((mode) => (
                <option key={mode.key} value={mode.key}>
                  {mode.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button disabled={pending} className="button mt-4">
          {labels.submit}
        </button>
        {response.error && <p role="alert">{labels[response.error]}</p>}
      </form>
      {data && (
        <div className="panel mt-4" aria-live="polite">
          {data.prices.source === 'mock' && (
            <p className="muted">{labels.mock}</p>
          )}
          <dl className="definition mt-2">
            <div>
              <dt>{labels.wealth}</dt>
              <dd>{money(data.zakatableWealthTiyin)}</dd>
            </div>
            <div>
              <dt>{labels.nisab}</dt>
              <dd>{money(data.nisabTiyin)}</dd>
            </div>
            <div>
              <dt>{labels.due}</dt>
              <dd>{money(data.zakatDueTiyin)}</dd>
            </div>
          </dl>
        </div>
      )}
    </>
  );
}
