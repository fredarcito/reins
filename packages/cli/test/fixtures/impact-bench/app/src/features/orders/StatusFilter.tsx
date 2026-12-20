import { ORDER_STATUSES } from './types';

export function StatusFilter() {
  return <select>{ORDER_STATUSES.map((status) => <option key={status}>{status}</option>)}</select>;
}
