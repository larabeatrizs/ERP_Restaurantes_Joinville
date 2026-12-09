import { isRecord } from './index.ts';
import { hasExactFields, isIsoDate, isStockDecimal, isStockId, isText } from './stock.ts';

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
export type InventoryRefreshInput = Omit<InventoryCountInput, 'quantidade'> & { acao: 'atualizar_referencia' };

export function isInventoryRefreshInput(value: unknown): value is InventoryRefreshInput {
  return isRecord(value) && hasExactFields(value, ['revisao', 'lote_id', 'camara_id', 'acao'])
    && value.acao === 'atualizar_referencia' && isStockId(value.revisao) && isStockId(value.lote_id) && isStockId(value.camara_id);
}

export interface InventoryCounted extends InventoryOpened { revisao: string }

export interface InventorySummary extends InventoryOpened {
  data_corte: string; escopo: InventoryScope['tipo']; contagem_cega: boolean;
}
export interface InventoryList { inventarios: InventorySummary[]; mais: boolean }
export interface InventoryIndicator extends InventoryOpened {
  mais: boolean;
  produtos: {
    produto_id: string; medida_id: string; produto: string; medida: string;
    referencia: string; contagem: string; diferenca: string; valor: string; percentual: string | null;
  }[];
}

export function isInventoryIndicator(value: unknown): value is InventoryIndicator {
  return isRecord(value) && hasExactFields(value, ['inventario_id', 'produtos', 'mais']) && isStockId(value.inventario_id)
    && typeof value.mais === 'boolean' && Array.isArray(value.produtos) && value.produtos.length <= 50
    && value.produtos.every(row => isRecord(row)
      && hasExactFields(row, ['produto_id', 'medida_id', 'produto', 'medida', 'referencia', 'contagem', 'diferenca', 'valor', 'percentual'])
      && isStockId(row.produto_id) && isStockId(row.medida_id) && isText(row.produto, 200) && isText(row.medida, 100)
      && isStockDecimal(row.referencia, { calculated: true }) && isStockDecimal(row.contagem, { calculated: true })
      && isStockDecimal(row.diferenca, { calculated: true, signed: true }) && isStockDecimal(row.valor, { calculated: true, signed: true })
      && (row.percentual === null || isStockDecimal(row.percentual, { calculated: true })));
}
export interface InventoryPosition {
  lote_id: string; camara_id: string; lote: string; produto: string; camara: string; medida: string;
  contagem: string | null; referencia: string | null;
  valor_unitario_referencia?: string | null;
}
export interface InventoryDetail extends InventorySummary, InventoryCounted {
  pode_contar: boolean; itens: InventoryPosition[]; mais: boolean;
  encerrado?: boolean; pode_aprovar?: boolean; pendentes?: number | null;
}

const summaryFields = ['inventario_id', 'data_corte', 'escopo', 'contagem_cega'];
function inventorySummary(value: Record<string, unknown>): boolean {
  return isStockId(value.inventario_id) && isIsoDate(value.data_corte) && typeof value.contagem_cega === 'boolean'
    && (value.escopo === 'GERAL' || value.escopo === 'CATEGORIA' || value.escopo === 'CAMARA');
}
export function isInventoryList(value: unknown): value is InventoryList {
  return isRecord(value) && hasExactFields(value, ['inventarios', 'mais']) && typeof value.mais === 'boolean'
    && Array.isArray(value.inventarios) && value.inventarios.length <= 25
    && value.inventarios.every(row => isRecord(row) && hasExactFields(row, summaryFields) && inventorySummary(row));
}
export function isInventoryDetail(value: unknown): value is InventoryDetail {
  return isRecord(value) && hasExactFields(value, [...summaryFields, 'revisao', 'pode_contar', 'itens', 'mais'], ['encerrado', 'pode_aprovar', 'pendentes'])
    && inventorySummary(value) && isStockId(value.revisao) && typeof value.pode_contar === 'boolean'
    && (value.encerrado === undefined || typeof value.encerrado === 'boolean')
    && (value.pode_aprovar === undefined || typeof value.pode_aprovar === 'boolean')
    && (value.pendentes == null || (typeof value.pendentes === 'number' && Number.isSafeInteger(value.pendentes) && value.pendentes >= 0))
    && typeof value.mais === 'boolean' && Array.isArray(value.itens) && value.itens.length <= 50
    && value.itens.every(row => isRecord(row)
      && hasExactFields(row, ['lote_id', 'camara_id', 'lote', 'produto', 'camara', 'medida', 'contagem', 'referencia'], ['valor_unitario_referencia'])
      && isStockId(row.lote_id) && isStockId(row.camara_id)
      && isText(row.lote, 100) && isText(row.produto, 200) && isText(row.camara, 200) && isText(row.medida, 100)
      && (row.contagem === null || isStockDecimal(row.contagem))
      && (value.contagem_cega && value.pendentes == null ? row.referencia === null : isStockDecimal(row.referencia))
      && (value.pendentes == null ? row.valor_unitario_referencia == null : isStockDecimal(row.valor_unitario_referencia)));
}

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
