import { bytesToBase64 } from '../approvals/codec';
import { SwapRecord, tauriInvoke } from './history';
import { depositAddress, depositTx, linksOf, payoutTx, refundTx, trackerUrl } from './historyLinks';
import { humanAmount } from './providers/common';
import { STATUS_LABELS } from './historyLabels';
import { getLang, tr } from './i18n';
import { Cell, Column, toCsv, toXlsx } from './spreadsheet';

export type ExportFormat = 'xlsx' | 'csv';

/** One column of the table: its title, its width and what it shows of a swap. */
type Field = [title: string, width: number, value: (r: SwapRecord) => Cell | undefined];

const whole = (amount: string, decimals: number) => Number(humanAmount(BigInt(amount), decimals));
const number = (value?: string) => (value ? Number(value) : null);
const linked = (link: { hash: string; url: string | null } | null): Cell => (link ? (link.url ? { text: link.hash, url: link.url } : link.hash) : null);

const FIELDS = (): Field[] => [
  [tr('Date'), 19, (r) => new Date(r.createdAt)],
  [tr('Ended'), 19, (r) => (r.finishedAt ? new Date(r.finishedAt) : null)],
  [tr('Status'), 13, (r) => tr(STATUS_LABELS[r.status])],
  [tr('Service'), 16, (r) => r.providerName],
  [tr('Route'), 20, (r) => r.via],
  [tr('From network'), 15, (r) => r.from.chainName],
  [tr('Coin sent'), 11, (r) => r.from.symbol],
  [tr('Amount sent'), 16, (r) => whole(r.from.amount, r.from.decimals)],
  [tr('Sent, $'), 12, (r) => r.from.usd],
  [tr('To network'), 15, (r) => r.to.chainName],
  [tr('Coin received'), 11, (r) => r.outcome?.receivedSymbol ?? r.to.symbol],
  [tr('Received'), 16, (r) => number(r.outcome?.received)],
  [tr('Expected by the quote'), 16, (r) => whole(r.to.expected, r.to.decimals)],
  [tr('Expected, $'), 12, (r) => r.to.usd],
  [tr('Minimum by the quote'), 16, (r) => whole(r.to.min, r.to.decimals)],
  [
    tr('Rate'),
    16,
    (r) => {
      const got = number(r.outcome?.received);
      const given = whole(r.from.amount, r.from.decimals);
      // Of what came, never of the quote.
      return got && given ? Number((got / given).toPrecision(12)) : null;
    },
  ],
  [tr('Network fee'), 14, (r) => number(r.outcome?.fee?.amount)],
  [tr('Fee coin'), 9, (r) => r.outcome?.fee?.symbol],
  [tr('Returned'), 14, (r) => number(r.outcome?.refunded)],
  [tr('Sender'), 46, (r) => r.user],
  [tr('Receiver'), 46, (r) => r.receiver],
  [tr('Sending TX'), 68, (r) => linked(depositTx(r))],
  [tr('Payout TX'), 68, (r) => linked(payoutTx(r))],
  [tr('Refund TX'), 68, (r) => linked(refundTx(r))],
  [tr('Approval TX'), 68, (r) => linked(linksOf(r, 'approve'))],
  [tr('Approval reset TX'), 68, (r) => linked(linksOf(r, 'reset'))],
  [tr('Deposit address'), 46, (r) => linked(depositAddress(r))],
  [tr('Tracking page'), 50, (r) => {
    const url = trackerUrl(r);
    return url ? { text: url, url } : null;
  }],
  [tr('Contract of the coin sent'), 46, (r) => r.from.address],
  [tr('Contract of the coin received'), 46, (r) => r.to.address],
  [tr('Note'), 40, (r) => (r.detail ? tr(r.detail) : null)],
  [tr('Record number'), 24, (r) => r.id],
];

export function historyTable(records: SwapRecord[]): { columns: Column[]; rows: Cell[][] } {
  const fields = FIELDS();
  return {
    columns: fields.map(([title, width]) => ({ title, width })),
    rows: records.map((record) => fields.map(([, , value]) => value(record) ?? null)),
  };
}

/** Asks where to save the history and writes it there. Returns the path, or null when put off. */
export async function exportHistory(records: SwapRecord[], format: ExportFormat): Promise<string | null> {
  const { columns, rows } = historyTable(records);
  const bytes = format === 'xlsx' ? toXlsx(tr('Swap history'), columns, rows) : toCsv(columns, rows, getLang() === 'ru' ? 'ru' : 'en');
  const today = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const name = `coinman-swaps-${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}.${format}`;
  const invoke = tauriInvoke();
  if (invoke) return (await invoke('export_table', { name, data: bytesToBase64(bytes) })) as string | null;
  // Outside the desktop shell: an ordinary download.
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}
