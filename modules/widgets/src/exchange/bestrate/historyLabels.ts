import type { SwapStatus } from './history';

export const STATUS_LABELS: Record<SwapStatus, string> = {
  sending: 'Sending',
  pending: 'In progress',
  done: 'Completed',
  refunded: 'Refunded',
  failed: 'Failed',
  cancelled: 'Cancelled',
};
