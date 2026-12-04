import type { StockBalance } from './stock.ts';
import { isStockDecimal } from './stock.ts';
import { csvDocument } from './csv.ts';
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();
export function filterBalances(rows: StockBalance[], query: string): StockBalance[] {
  const q = normalize(query);
  return rows.filter(row => normalize(`${row.produto} ${row.lote} ${row.local}`).includes(q));
}
function units(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 1000000000000n + BigInt(fraction.padEnd(12, '0'));
}
/** Quantity and price stay exact; only the displayed total rounds half up to cents. */
export function stockTotalCents(rows: Pick<StockBalance, 'quantidade' | 'valor_unitario'>[]): bigint {
  const total = rows.reduce((sum, row) => sum + units(row.quantidade) * units(row.valor_unitario), 0n);
  const centScale = 10n ** 22n;
  return (total + centScale / 2n) / centScale;
}

function scaledText(value: bigint, places: number): string {
  const absolute = (value < 0n ? -value : value).toString().padStart(places + 1, '0');
  return `${value < 0n ? '-' : ''}${absolute.slice(0, -places)}.${absolute.slice(-places)}`;
}

export function inventoryDifference(expected: string, counted: string, unitPrice: string) {
  if (![expected, counted, unitPrice].every(value => isStockDecimal(value))) return undefined;
  const balance = units(expected);
  const delta = units(counted) - balance;
  const absolute = delta < 0n ? -delta : delta;
  const centsScale = 10n ** 22n;
  const cents = (absolute * units(unitPrice) + centsScale / 2n) / centsScale;
  return {
    quantidade: scaledText(delta / 1000000n, 6),
    valor: scaledText(delta < 0n ? -cents : cents, 2),
    percentual: balance === 0n ? null : scaledText((absolute * 10000n + balance / 2n) / balance, 2),
  };
}
export function balancesCsv(rows: StockBalance[], unit: string): string {
  return csvDocument([['Unidade', 'Produto', 'Lote', 'Validade', 'Local', 'Quantidade', 'Unidade de medida', 'Valor unitário'], ...rows.map(row => [unit, row.produto, row.lote, row.validade?.split('-').reverse().join('/') ?? '', row.local, row.quantidade.replace('.', ','), row.unidade_medida, row.valor_unitario.replace('.', ',')])]);
}
