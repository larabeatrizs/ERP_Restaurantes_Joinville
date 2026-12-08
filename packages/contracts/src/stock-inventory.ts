import { isRecord } from './index.ts';
import { hasExactFields, isIsoDate, isStockDecimal, isStockId } from './stock.ts';

export type InventoryScope =
  | { tipo: 'GERAL' }
  | { tipo: 'CATEGORIA'; categoria_id: string }
  | { tipo: 'CAMARA'; camara_id: string };

export interface InventoryOpeningInput {
  data_corte: string;
  escopo: InventoryScope;
  contagem_cega: boolean;
}

export interface InventoryOpened { inventario_id: string }

export function isInventoryOpened(value: unknown): value is InventoryOpened {
  return isRecord(value) && hasExactFields(value, ['inventario_id']) && isStockId(value.inventario_id);
}

export interface InventoryCountInput {
  revisao: string;
  lote_id: string;
  camara_id: string;
  quantidade: string;
}

export interface InventoryCounted extends InventoryOpened { revisao: string }

export function isInventoryCounted(value: unknown): value is InventoryCounted {
  return isRecord(value) && hasExactFields(value, ['inventario_id', 'revisao'])
    && isStockId(value.inventario_id) && isStockId(value.revisao);
}

function isInventoryScope(value: unknown): value is InventoryScope {
  if (!isRecord(value)) return false;
  switch (value.tipo) {
    case 'GERAL': return hasExactFields(value, ['tipo']);
    case 'CATEGORIA': return hasExactFields(value, ['tipo', 'categoria_id']) && isStockId(value.categoria_id);
    case 'CAMARA': return hasExactFields(value, ['tipo', 'camara_id']) && isStockId(value.camara_id);
    default: return false;
  }
}

export function isInventoryOpeningInput(value: unknown): value is InventoryOpeningInput {
  return isRecord(value) && hasExactFields(value, ['data_corte', 'escopo', 'contagem_cega'])
    && isIsoDate(value.data_corte) && isInventoryScope(value.escopo) && typeof value.contagem_cega === 'boolean';
}

export function isInventoryCountInput(value: unknown): value is InventoryCountInput {
  return isRecord(value) && hasExactFields(value, ['revisao', 'lote_id', 'camara_id', 'quantidade'])
    && isStockId(value.revisao) && isStockId(value.lote_id) && isStockId(value.camara_id)
    && isStockDecimal(value.quantidade);
}
