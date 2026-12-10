import { isRecord } from './index.ts';
import { mealTypes } from './calendar.ts';
import type { MealType } from './calendar.ts';
import { hasExactFields, isIsoDate, isStockDecimal, isStockId, isText } from './stock.ts';

const periodFields = ['inicio', 'fim', 'tipo_periodo'];
export interface MenuPeriod { inicio: string; fim: string; tipo_periodo: 'SEMANAL' | 'MENSAL' }
export interface MenuMeal { data: string; tipo_refeicao: MealType }
export interface MenuGrade { refeicoes: MenuMeal[] }
export interface MenuDraft extends MenuPeriod { chave: string; refeicoes: (MenuMeal & { estimadas: number })[] }
export interface MenuDraftResult { cardapio_id: string; versao_id: string }
export interface MenuDraftSummary extends MenuPeriod, MenuDraftResult {}
export interface MenuDraftDetail extends MenuDraftSummary { revisao: string; refeicoes: MenuDraft['refeicoes'] }
export interface MenuDraftPage { rascunhos: MenuDraftSummary[]; proximo: string | null }
export interface PublishedMenuPage { publicados: MenuDraftSummary[]; proximo: string | null }
export interface MenuPublicationInput { revisao: string; motivo: string }
export interface MenuPublication { versao_id: string; revisao: string }
export interface MenuForecast {
  versao_id: string;
  margem_percentual: string;
  insumos: { produto_id: string; produto: string; medida_id: string; medida: string; necessidade: string }[];
}
export interface MenuCategoryMarginInput { revisao: string; margem_percentual: string | null; motivo: string }
export interface MenuCategoryMargin {
  categoria_id: string; revisao: string; margem_percentual: string | null; margem_padrao: string;
}
function isMargin(value: unknown): value is string {
  return typeof value === 'string' && /^(?:100(?:\.0{1,2})?|(?:0|[1-9][0-9]?)(?:\.\d{1,2})?)$/.test(value);
}
export function isMenuCategoryMarginInput(value: unknown): value is MenuCategoryMarginInput {
  return isRecord(value) && hasExactFields(value, ['revisao','margem_percentual','motivo'])
    && isStockId(value.revisao) && (value.margem_percentual === null || isMargin(value.margem_percentual))
    && isText(value.motivo, 500) && value.motivo.trim().length >= 3;
}
export function isMenuCategoryMargin(value: unknown, category: string): value is MenuCategoryMargin {
  return isRecord(value) && hasExactFields(value, ['categoria_id','revisao','margem_percentual','margem_padrao'])
    && value.categoria_id === category && isStockId(value.revisao) && isMargin(value.margem_padrao)
    && (value.margem_percentual === null || isMargin(value.margem_percentual));
}

export interface MenuForecastWithStock extends MenuForecast {
  insumos: (MenuForecast['insumos'][number] & {
    categoria: string; saldo_atual: string | null; estoque_minimo: string | null;
  })[];
}
export interface MenuForecastWithMargins extends MenuForecastWithStock {
  insumos: (MenuForecastWithStock['insumos'][number] & {
    categoria_id: string; margem_aplicada: string; pode_editar_margem: boolean;
    embalagem_compra?: { descricao: string; quantidade: string } | null;
    primeiro_uso?: string | null; vespera_primeiro_uso?: string | null;
  })[];
}

export function isMenuForecastWithMargins(value: unknown, version: string): value is MenuForecastWithMargins {
  if (!isForecastEnvelope(value, version)) return false;
  const stockRows = [];
  for (const row of value.insumos) {
    if (!isRecord(row)) return false;
    const { categoria_id, margem_aplicada, pode_editar_margem, embalagem_compra, primeiro_uso, vespera_primeiro_uso, ...stock } = row;
    if (!isStockId(categoria_id) || !isMargin(margem_aplicada) || typeof pode_editar_margem !== 'boolean') return false;
    if (embalagem_compra != null && (!isRecord(embalagem_compra) || !hasExactFields(embalagem_compra, ['descricao', 'quantidade'])
      || !isText(embalagem_compra.descricao, 100) || !isStockDecimal(embalagem_compra.quantidade, { positive: true }))) return false;
    if (primeiro_uso != null || vespera_primeiro_uso != null) {
      if (!isIsoDate(primeiro_uso) || !isIsoDate(vespera_primeiro_uso)
        || Date.parse(primeiro_uso) - Date.parse(vespera_primeiro_uso) !== 86_400_000) return false;
    }
    stockRows.push(stock);
  }
  return isMenuForecastWithStock({ ...value, insumos: stockRows }, version);
}
export interface MenuForecastDetail {
  versao_id: string; produto_id: string; medida_id: string;
  linhas: (MenuMeal & { ordem: number; prato_versao_id: string; prato: string; estimadas: number; necessidade: string })[];
}

export function isMenuForecastDetail(value: unknown, version: string, product: string, measure: string): value is MenuForecastDetail {
  return isRecord(value) && hasExactFields(value, ['versao_id','produto_id','medida_id','linhas'])
    && value.versao_id === version && value.produto_id === product && value.medida_id === measure
    && Array.isArray(value.linhas) && value.linhas.length > 0 && value.linhas.every(row => {
      if (!isRecord(row)) return false;
      const { prato_versao_id, prato, estimadas, ordem, necessidade, ...meal } = row;
      return isMenuMeal(meal) && isStockId(prato_versao_id) && typeof prato === 'string'
        && positiveInteger(ordem) && typeof estimadas === 'number' && Number.isInteger(estimadas) && estimadas >= 0
        && isForecastQuantity(necessidade);
    });
}

function isForecastEnvelope(value: unknown, version: string): value is Omit<MenuForecast, 'insumos'> & { insumos: unknown[] } {
  return isRecord(value) && hasExactFields(value, ['versao_id','margem_percentual','insumos'])
    && value.versao_id === version && isMargin(value.margem_percentual)
    && Array.isArray(value.insumos);
}

function isForecastQuantity(value: unknown): value is string {
  return typeof value === 'string' && /^\d+\.\d{6}$/.test(value);
}

function isForecastRow(value: unknown): value is MenuForecast['insumos'][number] {
  return isRecord(value) && hasExactFields(value, ['produto_id','produto','medida_id','medida','necessidade'])
    && isStockId(value.produto_id) && isStockId(value.medida_id)
    && typeof value.produto === 'string' && typeof value.medida === 'string' && isForecastQuantity(value.necessidade);
}

export function isMenuForecast(value: unknown, version: string): value is MenuForecast {
  return isForecastEnvelope(value, version) && value.insumos.every(isForecastRow);
}

export function isMenuForecastWithStock(value: unknown, version: string): value is MenuForecastWithStock {
  return isForecastEnvelope(value, version) && value.insumos.every(row => {
    if (!isRecord(row)) return false;
    const { categoria, saldo_atual, estoque_minimo, ...base } = row;
    return isForecastRow(base) && typeof categoria === 'string'
      && (saldo_atual === null || isForecastQuantity(saldo_atual))
      && (estoque_minimo === null || (saldo_atual !== null && isForecastQuantity(estoque_minimo)));
  });
}

export function isMenuPublicationInput(value: unknown): value is MenuPublicationInput {
  return isRecord(value) && hasExactFields(value, ['revisao','motivo'])
    && isStockId(value.revisao) && isText(value.motivo, 500) && value.motivo.trim().length >= 3;
}

export function isMenuPublication(value: unknown, version: string): value is MenuPublication {
  return isRecord(value) && hasExactFields(value, ['versao_id','revisao'])
    && value.versao_id === version && isStockId(value.revisao);
}
export type MenuEstimateChanges = Pick<MenuDraftDetail, 'revisao' | 'refeicoes'> & { substituir?: true };
export type MenuDishChange = MenuMeal & { revisao: string } & (
  { acao: 'adicionar'; prato_versao_id: string } | { acao: 'remover'; ordem: number }
);
export interface MenuMealDishes {
  revisao: string;
  pratos: { ordem: number; prato_versao_id: string; prato_id: string; numero: number; descricao: string }[];
}

const mealFields = ['data', 'tipo_refeicao'];
const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647;

export function isMenuMeal(value: unknown): value is MenuMeal {
  return isRecord(value) && hasExactFields(value, mealFields)
    && isIsoDate(value.data) && mealTypes.some(meal => meal === value.tipo_refeicao);
}

export function isMenuDishChange(value: unknown): value is MenuDishChange {
  if (!isRecord(value) || !isMenuMeal({ data: value.data, tipo_refeicao: value.tipo_refeicao }) || !isStockId(value.revisao)) return false;
  const fields = [...mealFields, 'acao', 'revisao'];
  if (value.acao === 'adicionar') return hasExactFields(value, [...fields, 'prato_versao_id']) && isStockId(value.prato_versao_id);
  return value.acao === 'remover' && hasExactFields(value, [...fields, 'ordem']) && positiveInteger(value.ordem);
}

export function isMenuMealDishes(value: unknown): value is MenuMealDishes {
  if (!isRecord(value) || !hasExactFields(value, ['revisao', 'pratos']) || !isStockId(value.revisao) || !Array.isArray(value.pratos)) return false;
  let last = 0;
  for (const row of value.pratos) {
    if (!isRecord(row) || !hasExactFields(row, ['ordem', 'prato_versao_id', 'prato_id', 'numero', 'descricao'])
      || !positiveInteger(row.ordem) || row.ordem <= last || !isStockId(row.prato_versao_id) || !isStockId(row.prato_id)
      || !positiveInteger(row.numero) || !isText(row.descricao, 200)) return false;
    last = row.ordem;
  }
  return true;
}

export function isMenuPeriod(value: unknown): value is MenuPeriod {
  if (!isRecord(value) || !hasExactFields(value, periodFields) || !isIsoDate(value.inicio) || !isIsoDate(value.fim)
    || (value.tipo_periodo !== 'SEMANAL' && value.tipo_periodo !== 'MENSAL')) return false;
  const days = (Date.parse(value.fim) - Date.parse(value.inicio)) / 86_400_000 + 1;
  return days >= 1 && days <= (value.tipo_periodo === 'SEMANAL' ? 7 : 31);
}

function validMeals(rows: unknown, period: MenuPeriod | undefined, draft: boolean): boolean {
  if (!Array.isArray(rows) || rows.length > 93) return false;
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isRecord(row) || !hasExactFields(row, draft ? ['data', 'tipo_refeicao', 'estimadas'] : ['data', 'tipo_refeicao'])
      || !isIsoDate(row.data) || (period && (row.data < period.inicio || row.data > period.fim))
      || !mealTypes.some(meal => meal === row.tipo_refeicao)) return false;
    if (draft && (typeof row.estimadas !== 'number' || !Number.isInteger(row.estimadas) || row.estimadas < 0 || row.estimadas > 2147483647)) return false;
    const key = `${row.data}:${row.tipo_refeicao}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

export function isMenuDraft(value: unknown): value is MenuDraft {
  if (!isRecord(value) || !hasExactFields(value, [...periodFields, 'chave', 'refeicoes'])) return false;
  const { chave, refeicoes, ...period } = value;
  return isMenuPeriod(period) && typeof chave === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chave)
    && Array.isArray(refeicoes) && refeicoes.length > 0 && validMeals(refeicoes, period, true);
}

export function isMenuGrade(value: unknown, period: MenuPeriod): value is MenuGrade {
  return isRecord(value) && hasExactFields(value, ['refeicoes']) && validMeals(value.refeicoes, period, false);
}

export function isMenuDraftResult(value: unknown): value is MenuDraftResult {
  return isRecord(value) && hasExactFields(value, ['cardapio_id', 'versao_id'])
    && isStockId(value.cardapio_id) && isStockId(value.versao_id);
}

function isMenuDraftSummary(value: unknown): value is MenuDraftSummary {
  if (!isRecord(value) || !hasExactFields(value, [...periodFields, 'cardapio_id', 'versao_id'])) return false;
  const { cardapio_id, versao_id, ...period } = value;
  return isMenuDraftResult({ cardapio_id, versao_id }) && isMenuPeriod(period);
}

export function isMenuDraftDetail(value: unknown, version: string): value is MenuDraftDetail {
  if (!isRecord(value) || !hasExactFields(value, [...periodFields, 'cardapio_id', 'versao_id', 'revisao', 'refeicoes'])) return false;
  const { refeicoes, revisao, ...summary } = value;
  return isMenuDraftSummary(summary) && summary.versao_id === version && isStockId(revisao) && validMeals(refeicoes, summary, true);
}

export function isMenuEstimateChanges(value: unknown): value is MenuEstimateChanges {
  return isRecord(value) && hasExactFields(value, ['revisao', 'refeicoes'], ['substituir']) && isStockId(value.revisao)
    && (!Object.hasOwn(value, 'substituir') || value.substituir === true)
    && Array.isArray(value.refeicoes) && value.refeicoes.length > 0 && validMeals(value.refeicoes, undefined, true);
}

export function isMenuDraftPage(value: unknown, cursor?: string): value is MenuDraftPage {
  return isRecord(value) && hasExactFields(value, ['rascunhos', 'proximo'])
    && isMenuPage(value.rascunhos, value.proximo, cursor);
}

export function isPublishedMenuPage(value: unknown, cursor?: string): value is PublishedMenuPage {
  return isRecord(value) && hasExactFields(value, ['publicados', 'proximo'])
    && isMenuPage(value.publicados, value.proximo, cursor);
}

function isMenuPage(rows: unknown, next: unknown, cursor?: string): boolean {
  if (!Array.isArray(rows) || rows.length > 25) return false;
  let last = cursor;
  for (const row of rows) {
    if (!isMenuDraftSummary(row) || (last && BigInt(row.versao_id) >= BigInt(last))) return false;
    last = row.versao_id;
  }
  return next === null || (rows.length === 25 && next === last);
}
