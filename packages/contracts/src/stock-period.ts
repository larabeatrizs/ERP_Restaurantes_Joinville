import { hasExactFields, isIsoDate, isStockId, isText } from './stock.ts';
import { isRecord } from './index.ts';

export interface StockPeriod {
  mes: string;
  estado: 'ABERTO' | 'FECHADO' | 'REABERTO';
  revisao: string | null;
  fechar: boolean;
  reabrir: boolean;
}

export interface StockPeriodChange {
  mes: string;
  estado: 'FECHADO' | 'REABERTO';
  revisao: string | null;
  motivo: string;
}

export const isStockPeriodMonth = (value: unknown): value is string => isIsoDate(value) && value.endsWith('-01');

export function isStockPeriodChange(value: unknown): value is StockPeriodChange {
  return isRecord(value) && hasExactFields(value, ['mes','estado','revisao','motivo'])
    && isStockPeriodMonth(value.mes) && (value.estado === 'FECHADO' || value.estado === 'REABERTO')
    && (isStockId(value.revisao) || (value.revisao === null && value.estado === 'FECHADO'))
    && isText(value.motivo, 500) && value.motivo.trim().length >= 3;
}

export function isStockPeriod(value: unknown, month: string): value is StockPeriod {
  return isRecord(value) && hasExactFields(value, ['mes','estado','revisao','fechar','reabrir'])
    && value.mes === month && typeof value.fechar === 'boolean' && typeof value.reabrir === 'boolean'
    && (value.estado === 'ABERTO' ? value.revisao === null
      : (value.estado === 'FECHADO' || value.estado === 'REABERTO') && isStockId(value.revisao));
}
