import { api, maybe, requireStaff } from '../lib/api';
import { type Label, type Translate, adminLocale, t } from '../lib/i18n';
import { catalogAction, type Catalog } from './actions';
import { Form } from './forms';
import { Empty, messages } from './ui';

type Item = {
  id: string;
  name: string;
  [key: string]: string | number | boolean | null;
};
type Input = {
  key: string;
  label: Label;
  kind?: 'checkbox' | 'decimal' | 'type';
  optional?: boolean;
};
const bank: Input = { key: 'bankAccount', label: 'account' };
const definitions: Record<Catalog, Input[]> = {
  funds: [
    { key: 'legalId', label: 'legalId' },
    bank,
    { key: 'contacts', label: 'contacts' },
  ],
  payees: [
    { key: 'type', label: 'type', kind: 'type' },
    bank,
    { key: 'contactUserId', label: 'contactUserId', optional: true },
  ],
  mosques: [
    { key: 'address', label: 'address' },
    { key: 'region', label: 'region' },
    { key: 'district', label: 'district' },
    { key: 'source', label: 'source' },
    { key: 'lat', label: 'lat', kind: 'decimal' },
    { key: 'lng', label: 'lng', kind: 'decimal' },
    { key: 'jumaTime', label: 'jumaTime', optional: true },
    { key: 'imam', label: 'imam', optional: true },
    { key: 'womenSection', label: 'womenSection', kind: 'checkbox' },
    { key: 'wudu', label: 'wudu', kind: 'checkbox' },
    { key: 'parking', label: 'parking', kind: 'checkbox' },
    { key: 'accessible', label: 'accessible', kind: 'checkbox' },
  ],
};

function Fields({
  catalog,
  text,
  item,
}: {
  catalog: Catalog;
  text: Translate;
  item?: Item;
}) {
  return (
    <>
      <label>
        {text('name')}
        <input name="name" defaultValue={item?.name} required maxLength={150} />
      </label>
      {definitions[catalog].map((input) => (
        <label key={input.key}>
          {text(input.label)}
          {input.kind === 'checkbox' ? (
            <input
              type="checkbox"
              name={input.key}
              defaultChecked={item?.[input.key] === true}
            />
          ) : input.kind === 'type' ? (
            <select
              name={input.key}
              defaultValue={String(item?.[input.key] ?? 'CLINIC')}
            >
              {(['CLINIC', 'VENDOR', 'UNIVERSITY', 'BENEFICIARY'] as const).map((type) => (
                <option key={type} value={type}>
                  {text(type)}
                </option>
              ))}
            </select>
          ) : (
            <input
              name={input.key}
              defaultValue={String(item?.[input.key] ?? '')}
              required={!input.optional}
              inputMode={input.kind === 'decimal' ? 'decimal' : 'text'}
              maxLength={250}
            />
          )}
        </label>
      ))}
    </>
  );
}

export async function CatalogPage({ catalog }: { catalog: Catalog }) {
  const [{ token }, locale] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
  ]);
  const text = t(locale);
  const feedback = messages(text);
  const items = await maybe(api<Item[]>('/' + catalog, { token }));
  return (
    <>
      <h1>{text(catalog)}</h1>
      <div className="panel">
        <h2>{text('create')}</h2>
        <Form
          action={catalogAction.bind(null, catalog, '', false)}
          labels={feedback}
        >
          <Fields catalog={catalog} text={text} />
          <button className="primary">{text('create')}</button>
        </Form>
      </div>
      {items?.length ? (
        items.map((item) => (
          <details className="panel" key={item.id}>
            <summary className="cursor-pointer font-semibold">
              {item.name}
            </summary>
            <div className="mt-3">
              <Form
                action={catalogAction.bind(null, catalog, item.id, false)}
                labels={feedback}
              >
                <Fields catalog={catalog} text={text} item={item} />
                <button>{text('update')}</button>
              </Form>
            </div>
            <div className="mt-3">
              <Form
                action={catalogAction.bind(null, catalog, item.id, true)}
                labels={feedback}
              >
                <button className="error">{text('delete')}</button>
              </Form>
            </div>
          </details>
        ))
      ) : (
        <Empty loaded={Boolean(items)} text={text} />
      )}
    </>
  );
}
