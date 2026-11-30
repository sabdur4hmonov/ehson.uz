import { api, maybe, requireStaff } from '../../lib/api';
import { adminLocale, t } from '../../lib/i18n';
import { Form } from '../forms';
import { Empty, messages } from '../ui';
import { updateNatura } from './actions';

type Item = {
  id: string;
  direction: 'OFFER' | 'REQUEST';
  itemName: string;
  region: string;
  state: 'SUBMITTED' | 'PUBLISHED';
  quantity: number;
  reservedQuantity: number;
  canModerate: boolean;
  fund: { id: string; name: string };
};
type Volunteer = { id: string; name: string; region: string };
type Delivery = {
  id: string;
  state: 'ASSIGNED' | 'PICKED_UP';
  offer: { itemName: string; fund: { name: string } };
  request: { itemName: string };
  quantity: number;
  volunteerId: string;
  pickupSite: string;
  deliverySite: string;
};

export default async function NaturaStaffPage() {
  const [{ token }, locale] = await Promise.all([
    requireStaff(['ADMIN']),
    adminLocale(),
  ]);
  const text = t(locale);
  const labels = messages(text);
  const workspace = await maybe(
    api<{ listings: Item[]; volunteers: Volunteer[]; deliveries: Delivery[] }>(
      '/natura/staff',
      { token },
    ),
  );
  if (!workspace) return <Empty loaded={false} text={text} />;
  const pending = workspace.listings.filter(
    (item) => item.state === 'SUBMITTED',
  );
  const available = workspace.listings.filter(
    (item) =>
      item.state === 'PUBLISHED' && item.quantity > item.reservedQuantity,
  );
  const offers = available.filter((item) => item.direction === 'OFFER');
  const requests = available.filter((item) => item.direction === 'REQUEST');
  const itemOptions = (items: Item[]) =>
    items.map((item) => (
      <option key={item.id} value={item.id}>
        {item.itemName} · {item.fund.name} · {item.region} ·{' '}
        {item.quantity - item.reservedQuantity}
      </option>
    ));
  const volunteers = (current?: string) => (
    <label>
      {text('naturaCourier')}
      <select name="volunteerId" defaultValue={current} required>
        {workspace.volunteers.map((volunteer) => (
          <option key={volunteer.id} value={volunteer.id}>
            {volunteer.name} · {volunteer.region}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <h1>{text('natura')}</h1>
      <h2>{text('naturaReview')}</h2>
      {!pending.length && <Empty loaded text={text} />}
      {pending.map((item) => (
        <article className="panel" key={item.id}>
          <h3>{item.itemName}</h3>
          <p>
            {text(item.direction === 'OFFER' ? 'naturaOffer' : 'naturaRequest')}{' '}
            · {item.fund.name} · {item.region} · {item.quantity}
          </p>
          {item.canModerate && (
            <Form
              action={updateNatura.bind(null, 'review', item.id)}
              labels={labels}
            >
              <button name="decision" value="approve">
                {text('verify')}
              </button>
              <button name="decision" value="reject">
                {text('hasharReject')}
              </button>
            </Form>
          )}
        </article>
      ))}
      <h2>{text('naturaAssign')}</h2>
      {offers.length && requests.length && workspace.volunteers.length ? (
        <section className="panel">
          <Form action={updateNatura.bind(null, 'assign', '')} labels={labels}>
            <label>
              {text('naturaOffer')}
              <select name="offerId" required>
                {itemOptions(offers)}
              </select>
            </label>
            <label>
              {text('naturaRequest')}
              <select name="requestId" required>
                {itemOptions(requests)}
              </select>
            </label>
            {volunteers()}
            <label>
              {text('naturaQuantity')}
              <input
                name="quantity"
                type="number"
                min={1}
                max={100000}
                defaultValue={1}
                required
              />
            </label>
            <label>
              {text('naturaPickupSite')}
              <input name="pickupSite" minLength={4} maxLength={200} required />
            </label>
            <label>
              {text('naturaDeliverySite')}
              <input
                name="deliverySite"
                minLength={4}
                maxLength={200}
                required
              />
            </label>
            <button className="primary">{text('naturaAssign')}</button>
          </Form>
        </section>
      ) : (
        <p>{text('naturaNoPair')}</p>
      )}
      {workspace.deliveries.map((delivery) => (
        <article className="panel" key={delivery.id}>
          <h3>
            {delivery.offer.itemName} · {delivery.request.itemName}
          </h3>
          <p>
            {delivery.offer.fund.name} · {delivery.quantity} ·{' '}
            {text(
              delivery.state === 'ASSIGNED'
                ? 'naturaAssign'
                : 'naturaInTransit',
            )}
          </p>
          <p>
            {delivery.pickupSite} → {delivery.deliverySite}
          </p>
          {workspace.volunteers.length > 0 && (
            <Form
              action={updateNatura.bind(null, 'reassign', delivery.id)}
              labels={labels}
            >
              {volunteers(delivery.volunteerId)}
              <button>{text('naturaReassign')}</button>
            </Form>
          )}
          {delivery.state === 'ASSIGNED' && (
            <Form
              action={updateNatura.bind(null, 'cancel', delivery.id)}
              labels={labels}
            >
              <button>{text('naturaCancel')}</button>
            </Form>
          )}
        </article>
      ))}
    </>
  );
}
