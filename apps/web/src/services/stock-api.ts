import { isRecord, isPositiveBigint, isStockLotTrace, isStockMealTrace, isWithdrawalAllocation, isWithdrawalMeals } from '@erp/contracts';
import { isInventoryCounted, isInventoryDetail, isInventoryIndicator, isInventoryList, isInventoryOpened } from '@erp/contracts';
import { isHabitualSuppliers } from '@erp/contracts';
import type { HabitualSuppliers, HabitualSuppliersInput } from '@erp/contracts';
import type { InventoryIndicator } from '@erp/contracts';
import type { InventoryCountInput, InventoryCounted, InventoryDetail, InventoryList, InventoryOpened, InventoryOpeningInput, InventoryRefreshInput } from '@erp/contracts';
import type { WithdrawalAllocationInput } from '@erp/contracts';
import { isStockPeriod } from '@erp/contracts';
import type { StockPeriodChange } from '@erp/contracts';
import { isImportedProducts, isStockAlerts, isStockExpiry, isStockLedger } from '@erp/contracts';
import type { ImportedProducts, StockAlerts, StockExpiry, StockLedger, StockLedgerQuery } from '@erp/contracts';
import type { ProdutoInput, Product, EntradaInput, Receipt, StockContext, ProductList, ReceiptList, StockBalances } from '@erp/contracts';
import { RequestError } from './api.ts';
import { isWithdrawal,isWithdrawalPanel } from '@erp/contracts';
import type { WithdrawalInput,WithdrawalReview,Withdrawal,WithdrawalPanel } from '@erp/contracts';
import { isStockId, isStockLossPanel, isStockLossRegistrationContext } from '@erp/contracts';
import { isStockLossBatchResult } from '@erp/contracts';
import { isStockLossReport } from '@erp/contracts';
import type { StockLossReport, StockLossReportQuery } from '@erp/contracts';
import { isMenuDraftDetail, isMenuDraftPage, isMenuDraftResult, isMenuGrade, isMenuMealDishes } from '@erp/contracts';
import type { MenuDishChange, MenuDraft, MenuDraftDetail, MenuDraftPage, MenuDraftResult, MenuEstimateChanges, MenuGrade, MenuMeal, MenuMealDishes, MenuPeriod } from '@erp/contracts';
import { isMenuPublication } from '@erp/contracts';
import type { MenuPublicationInput } from '@erp/contracts';
import { isMenuCategoryMargin, isMenuForecastDetail, isMenuForecastWithMargins, isPublishedMenuPage } from '@erp/contracts';
import type { MenuCategoryMarginInput } from '@erp/contracts';
import { isDishIngredients, isDishRecipe, isDishSearchPage } from '@erp/contracts';
import type { DishIngredientOption, DishRecipe, DishRecipeInput, DishRecipeVersionInput, DishSearchPage, DishSearchQuery } from '@erp/contracts';
import type { StockLossBatchRegistration } from '@erp/contracts';
import type { StockLossReviewState, StockLossPanel, StockLossRegistration, StockLossRegistrationContext } from '@erp/contracts';

export class StockApi {
  async habitualSuppliers(unit: string, id: string, input?: HabitualSuppliersInput): Promise<HabitualSuppliers> {
    if (!isPositiveBigint(id)) throw new RequestError(400);
    const data = await this.request(unit, `/produtos/${id}/fornecedores-habituais`, input, 'PATCH');
    if (!isHabitualSuppliers(data) || data.produto_id !== id) throw new RequestError(503);
    return data;
  }
  async lotTrace(unit: string, lot: string) {
    if (!isStockId(lot)) throw new RequestError(400);
    const data = await this.request(unit, `/estoque/rastreabilidade?${new URLSearchParams({ lote: lot })}`);
    if (!isStockLotTrace(data, lot)) throw new RequestError(503);
    return data;
  }
  async mealTrace(unit: string, meal: MenuMeal) {
    const data = await this.request(unit, `/estoque/rastreabilidade?${new URLSearchParams({ ...meal })}`);
    if (!isStockMealTrace(data, meal.data, meal.tipo_refeicao)) throw new RequestError(503);
    return data;
  }

  async publishedMenus(unit: string, cursor?: string) {
    if (cursor !== undefined && !isStockId(cursor)) throw new RequestError(400);
    const query = cursor ? `?${new URLSearchParams({ antes: cursor })}` : '';
    const data = await this.request(unit, `/cardapios/publicados${query}`);
    if (!isPublishedMenuPage(data, cursor)) throw new RequestError(503);
    return data;
  }

  async menuForecast(unit: string, version: string) {
    if (!isStockId(version)) throw new RequestError(400);
    const data = await this.request(unit, `/cardapios/publicados/${version}/previsao?saldo=1&margens=1`);
    if (!isMenuForecastWithMargins(data, version)) throw new RequestError(503);
    return data;
  }
  async menuCategoryMargin(unit: string, category: string, input?: MenuCategoryMarginInput) {
    if (!isStockId(category)) throw new RequestError(400);
    const data = await this.request(unit, `/cardapios/margens/${category}`, input, 'PATCH');
    if (!isMenuCategoryMargin(data, category)) throw new RequestError(503);
    return data;
  }
  async menuForecastDetail(unit: string, version: string, product: string, measure: string) {
    if (!isStockId(version) || !isStockId(product) || !isStockId(measure)) throw new RequestError(400);
    const query = new URLSearchParams({ produto: product, medida: measure });
    const data = await this.request(unit, `/cardapios/publicados/${version}/previsao?${query}`);
    if (!isMenuForecastDetail(data, version, product, measure)) throw new RequestError(503);
    return data;
  }

  async publishMenu(unit: string, version: string, input: MenuPublicationInput) {
    if (!isStockId(version)) throw new RequestError(400);
    const data = await this.request(unit, `/cardapios/rascunhos/${version}/publicar`, input);
    if (!isMenuPublication(data, version)) throw new RequestError(503);
    return data;
  }

  async stockPeriod(unit: string, mes: string, change?: StockPeriodChange) {
    const data = change
      ? await this.request(unit, '/estoque/periodo', change, 'PATCH')
      : await this.request(unit, `/estoque/periodo?${new URLSearchParams({ mes })}`);
    if (!isStockPeriod(data, mes)) throw new RequestError(503);
    return data;
  }

  async searchDishes(unit: string, query: DishSearchQuery): Promise<DishSearchPage> {
    const search = new URLSearchParams({ ...query });
    const data = await this.request(unit, `/pratos?${search}`);
    if (!isDishSearchPage(data, query)) throw new RequestError(503);
    return data;
  }

  async dishRecipe(unit: string, id: string, version: number): Promise<DishRecipe> {
    if (!isStockId(id) || !Number.isInteger(version) || version < 1) throw new RequestError(400);
    const data = await this.request(unit, `/pratos/${id}?numero=${version}`);
    if (!isDishRecipe(data) || data.id !== id || data.numero !== version) throw new RequestError(503);
    return data;
  }
  async dishIngredients(unit: string, query: string): Promise<DishIngredientOption[]> {
    const data = await this.request(unit, `/pratos/insumos?${new URLSearchParams({ q: query })}`);
    if (!isDishIngredients(data)) throw new RequestError(503);
    return data.insumos;
  }

  async createDishRecipe(unit: string, input: DishRecipeInput): Promise<DishRecipe> {
    const data = await this.request(unit, '/pratos', input);
    if (!isDishRecipe(data) || data.numero !== 1) throw new RequestError(503);
    return data;
  }

  async createDishRecipeVersion(unit: string, id: string, input: DishRecipeVersionInput): Promise<DishRecipe> {
    if (!isStockId(id)) throw new RequestError(400);
    const data = await this.request(unit, `/pratos/${id}/versoes`, input);
    if (!isDishRecipe(data) || data.id !== id || data.numero !== Number(input.numero) + 1) throw new RequestError(503);
    return data;
  }

  async editMenuEstimates(unit: string, version: string, changes: MenuEstimateChanges): Promise<MenuDraftDetail> {
    if (!isStockId(version)) throw new RequestError(400);
    const data = await this.request(unit, `/cardapios/rascunhos/${version}`, changes, 'PATCH');
    if (!isMenuDraftDetail(data, version)) throw new RequestError(503);
    return data;
  }

  async menuMealDishes(unit: string, version: string, input: MenuMeal | MenuDishChange): Promise<MenuMealDishes> {
    if (!isStockId(version)) throw new RequestError(400);
    const path = `/cardapios/rascunhos/${version}/pratos`;
    const data = 'acao' in input
      ? await this.request(unit, path, input, 'PATCH')
      : await this.request(unit, `${path}?${new URLSearchParams({ ...input })}`);
    if (!isMenuMealDishes(data)) throw new RequestError(503);
    return data;
  }
  async menuDrafts(unit: string, cursor?: string): Promise<MenuDraftPage> {
    if (cursor !== undefined && !isStockId(cursor)) throw new RequestError(400);
    const search = cursor ? `?${new URLSearchParams({ antes: cursor })}` : '';
    const data = await this.request(unit, `/cardapios/rascunhos${search}`);
    if (!isMenuDraftPage(data, cursor)) throw new RequestError(503);
    return data;
  }

  async menuDraft(unit: string, version: string): Promise<MenuDraftDetail> {
    if (!isStockId(version)) throw new RequestError(400);
    const data = await this.request(unit, `/cardapios/rascunhos/${version}`);
    if (!isMenuDraftDetail(data, version)) throw new RequestError(503);
    return data;
  }

  async menuGrade(unit: string, period: MenuPeriod): Promise<MenuGrade> {
    const data = await this.request(unit, `/cardapios/rascunho?${new URLSearchParams({ ...period })}`);
    if (!isMenuGrade(data, period)) throw new RequestError(503);
    return data;
  }

  async createMenuDraft(unit: string, input: MenuDraft): Promise<MenuDraftResult> {
    const data = await this.request(unit, '/cardapios/rascunho', input);
    if (!isMenuDraftResult(data)) throw new RequestError(503);
    return data;
  }

  async lossReport(unit: string, query: StockLossReportQuery): Promise<StockLossReport> {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) if (value !== undefined) params.set(name, value);
    const data = await this.request(unit, `/estoque/relatorio-perdas?${params}`);
    if (!isStockLossReport(data, unit, query)) throw new RequestError(503);
    return data;
  }

  async registerLossBatch(unit: string, input: StockLossBatchRegistration): Promise<string[]> {
    const data = await this.request(unit, '/estoque/perdas/lote', input);
    if (!isStockLossBatchResult(data, input.itens.length)) throw new RequestError(503);
    return data.ids;
  }

  async lossAttachment(unit: string, id: string): Promise<Blob> {
    if (!isStockId(id)) throw new RequestError(404);
    const response = await this.requestResponse(unit, `/estoque/perdas/${id}/anexo`);
    const mime = response.headers.get('Content-Type');
    if (mime !== 'image/jpeg' && mime !== 'image/png') throw new RequestError(503);
    return response.blob();
  }

  async lossRegistrationContext(unit: string): Promise<StockLossRegistrationContext> {
    const data = await this.request(unit, '/estoque/perdas/registro');
    if (!isStockLossRegistrationContext(data, unit)) throw new RequestError(503);
    return data;
  }

  async registerLoss(unit: string, input: StockLossRegistration): Promise<string> {
    const data = await this.request(unit, '/estoque/perdas/registro', input);
    if (!isStockId(data.id)) throw new RequestError(503);
    return data.id;
  }

  async pendingLosses(unit: string): Promise<StockLossPanel> {
    const data = await this.request(unit, '/estoque/perdas');
    if (!isStockLossPanel(data, unit)) throw new RequestError(503);
    return data;
  }

  async reviewLoss(unit: string, id: string, decision: StockLossReviewState): Promise<void> {
    if (!isPositiveBigint(id)) throw new RequestError(422);
    const data = await this.request(unit, `/estoque/perdas/${id}/revisao`, { estado: decision });
    if (data.id !== id || data.estado !== decision) throw new RequestError(503);
  }

  async importedProducts(unit:string,q='',offset=0):Promise<ImportedProducts>{const data=await this.request(unit,`/produtos-importados?${new URLSearchParams({q,offset:String(offset)})}`);if(!isImportedProducts(data))throw new RequestError(503);return data;}
  async completeImportedProduct(unit:string,id:string,input:ProdutoInput):Promise<Product>{if(!isPositiveBigint(id))throw new RequestError(422);const data=await this.request(unit,`/produtos-importados/${id}/concluir`,input);if(!isRecord(data.produto)||typeof data.produto.id!=='string'||typeof data.produto.revisao!=='string')throw new RequestError(503);return data.produto as unknown as Product;}
  async withdrawals(unit:string):Promise<WithdrawalPanel>{const data=await this.request(unit,'/requisicoes');if(!isWithdrawalPanel(data,unit))throw new RequestError(503);return data;}
  async withdrawalAllocation(unit: string, item: string, input?: WithdrawalAllocationInput) {
    if (!isStockId(item)) throw new RequestError(400);
    const path = `/requisicoes/itens/${item}/conciliacao`;
    const data = input ? await this.request(unit, path, input, 'PUT') : await this.request(unit, path);
    if (!isWithdrawalAllocation(data, item)) throw new RequestError(503);
    return data;
  }

  async withdrawalMeals(unit: string, item: string, date: string) {
    if (!isStockId(item)) throw new RequestError(400);
    const response = await this.requestResponse(unit, `/requisicoes/itens/${item}/conciliacao?${new URLSearchParams({ data: date })}`);
    const data: unknown = await response.json();
    if (!isWithdrawalMeals(data)) throw new RequestError(503);
    return data;
  }
  async registerWithdrawal(unit:string,input:WithdrawalInput):Promise<Withdrawal>{const data=await this.request(unit,'/requisicoes',input);if(!isWithdrawal(data.requisicao,unit))throw new RequestError(503);return data.requisicao;}
  async reviewWithdrawal(unit:string,id:string,input:WithdrawalReview):Promise<Withdrawal>{if(!isPositiveBigint(id))throw new RequestError(422);const data=await this.request(unit,`/requisicoes/${id}/conferencia`,input);if(!isWithdrawal(data.requisicao,unit)||data.requisicao.id!==id)throw new RequestError(503);return data.requisicao;}
  constructor(private token: () => Promise<string | undefined>) {}

  async alerts(unit: string): Promise<StockAlerts> {
    const data = await this.request(unit, '/estoque/alertas');
    if (!isStockAlerts(data, unit)) throw new RequestError(503);
    return data;
  }

  async expiry(unit: string): Promise<StockExpiry> {
    const data = await this.request(unit, '/estoque/vencimentos');
    if (!isStockExpiry(data, unit)) throw new RequestError(503);
    return data;
  }

  async ledger(unit: string, query: StockLedgerQuery, signal?: AbortSignal): Promise<StockLedger> {
    const { exportar, ...filters } = query;
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(filters)) {
      if (value !== undefined) params.set(name, String(value));
    }
    if (exportar) params.set('exportar', '1');
    const data = await this.request(unit, `/estoque/extrato?${params}`, undefined, 'GET', signal);
    if (!isStockLedger(data, unit, query)) throw new RequestError(503);
    return data;
  }

  private async request(unit: string, route: string, body?: unknown, method = 'POST', signal?: AbortSignal): Promise<Record<string, unknown>> {
    const response = await this.requestResponse(unit, route, body, method, signal);
    const data: unknown = await response.json();
    if (!isRecord(data)) throw new RequestError(503);
    return data;
  }

  private async requestResponse(unit: string, route: string, body?: unknown, method = 'POST', signal?: AbortSignal): Promise<Response> {
    if (!isPositiveBigint(unit)) throw new RequestError(404);
    const token = await this.token();
    if (!token) throw new RequestError(401);
    const timeout = AbortSignal.timeout(20000);
    const response = await fetch(`/api/unidades/${unit}${route}`, {
      method: body === undefined ? 'GET' : method,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) throw new RequestError(response.status);
    return response;
  }

  async context(unit: string): Promise<StockContext> {
    const data = await this.request(unit, '/estoque/contexto');
    if (!['medidas', 'categorias', 'fornecedores', 'locais'].every(key => Array.isArray(data[key])) || !isRecord(data.capacidades)
      || !['produto_escrever', 'recebimento_escrever', 'divergencia_aprovar'].every(key => typeof (data.capacidades as Record<string, unknown>)[key] === 'boolean')) throw new RequestError(503);
    return data as unknown as StockContext;
  }

  async openInventory(unit: string, key: string, input: InventoryOpeningInput): Promise<InventoryOpened> {
    const data = await this.request(unit, '/estoque/inventarios', { ...input, chave: key });
    if (!isInventoryOpened(data)) throw new RequestError(503);
    return data;
  }
  async inventoryList(unit: string, offset: number): Promise<InventoryList> {
    const data = await this.request(unit, `/estoque/inventarios?offset=${offset}`);
    if (!isInventoryList(data)) throw new RequestError(503);
    return data;
  }
  async inventoryDetail(unit: string, id: string, offset: number): Promise<InventoryDetail> {
    if (!isPositiveBigint(id)) throw new RequestError(400);
    const data = await this.request(unit, `/estoque/inventarios/${id}?offset=${offset}`);
    if (!isInventoryDetail(data) || data.inventario_id !== id) throw new RequestError(503);
    return data;
  }
  async countInventory(unit: string, id: string, input: InventoryCountInput | InventoryRefreshInput): Promise<InventoryCounted> {
    if (!isPositiveBigint(id)) throw new RequestError(400);
    const data = await this.request(unit, `/estoque/inventarios/${id}/contagens`, input, 'acao' in input ? 'PATCH' : 'POST');
    if (!isInventoryCounted(data) || data.inventario_id !== id) throw new RequestError(503);
    return data;
  }
  async approveInventory(unit: string, id: string, revision: string): Promise<InventoryCounted> {
    if (!isPositiveBigint(id)) throw new RequestError(400);
    const data = await this.request(unit, `/estoque/inventarios/${id}/aprovar`, { revisao: revision });
    if (!isInventoryCounted(data) || data.inventario_id !== id) throw new RequestError(503);
    return data;
  }
  async inventoryIndicator(unit: string, id: string, offset: number): Promise<InventoryIndicator> {
    if (!isPositiveBigint(id)) throw new RequestError(400);
    const data = await this.request(unit, `/estoque/inventarios/${id}/divergencias?offset=${offset}`);
    if (!isInventoryIndicator(data) || data.inventario_id !== id) throw new RequestError(503);
    return data;
  }

  async products(unit: string, query = '', status = 'ATIVO', offset = 0): Promise<ProductList> {
    const params = new URLSearchParams({ q: query, status, offset: String(offset) });
    const data = await this.request(unit, `/produtos?${params}`);
    if (!Array.isArray(data.produtos) || !Number.isSafeInteger(data.total)) throw new RequestError(503);
    return data as unknown as ProductList;
  }

  async saveProduct(unit: string, input: ProdutoInput, product?: Product): Promise<Product> {
    const data = await this.request(unit, product ? `/produtos/${product.id}` : '/produtos',
      product ? { ...input, revisao: product.revisao } : input, product ? 'PATCH' : 'POST');
    if (!isRecord(data.produto) || typeof data.produto.id !== 'string' || typeof data.produto.revisao !== 'string') throw new RequestError(503);
    return data.produto as unknown as Product;
  }
  async setProductStatus(unit: string, product: Product, status: 'ATIVO' | 'INATIVO'): Promise<Product> {
    const data = await this.request(unit, `/produtos/${product.id}/status`, { revisao: product.revisao, status });
    if (!isRecord(data.produto) || data.produto.id !== product.id || typeof data.produto.revisao !== 'string') throw new RequestError(503);
    return data.produto as unknown as Product;
  }
  async deleteProduct(unit: string, product: Product): Promise<void> {
    const data = await this.request(unit, `/produtos/${product.id}`, { revisao: product.revisao }, 'DELETE');
    if (data.excluida !== true) throw new RequestError(503);
  }

  async receipts(unit: string): Promise<ReceiptList> {
    const data = await this.request(unit, '/entradas');
    if (!Array.isArray(data.entradas)) throw new RequestError(503);
    return data as unknown as ReceiptList;
  }

  private async receiptMutation(unit: string, route: string, body: unknown): Promise<Receipt> {
    const data = await this.request(unit, route, body);
    if (!isRecord(data.entrada) || typeof data.entrada.id !== 'string' || !Array.isArray(data.entrada.itens)) throw new RequestError(503);
    return data.entrada as unknown as Receipt;
  }

  createReceipt(unit: string, input: EntradaInput): Promise<Receipt> {
    return this.receiptMutation(unit, '/entradas', input);
  }
  confirmReceipt(unit: string, id: string, key: string): Promise<Receipt> {
    return this.receiptMutation(unit, `/entradas/${id}/confirmar`, { chave: key });
  }
  approveReceipt(unit: string, id: string, reason: string): Promise<Receipt> {
    return this.receiptMutation(unit, `/entradas/${id}/aprovar-divergencia`, { motivo: reason });
  }
  async balances(unit: string): Promise<StockBalances> {
    const data = await this.request(unit, '/estoque/saldos');
    if (!Array.isArray(data.saldos)) throw new RequestError(503);
    return data as unknown as StockBalances;
  }
}

export function stockError(error: unknown): string {
  if (error instanceof RequestError) {
    if (error.status === 401) return 'Sua sessão precisa ser renovada. Entre novamente para continuar.';
    if (error.status === 403) return 'Você não tem permissão para esta ação. A aprovação também exige uma pessoa diferente de quem registrou a entrada.';
    if (error.status === 404) return 'Registro indisponível para esta unidade. Atualize a consulta.';
    if (error.status === 409) return 'Operação em conflito. Confira se a nota já foi registrada ou se há uma divergência pendente de aprovação.';
    if (error.status === 412) return 'Outra pessoa alterou este produto. Sua edição foi preservada; volte à lista e reabra o registro para carregar a versão atual.';
    if (error.status === 400 || error.status === 422) return 'Verifique os campos informados. Os dados digitados foram preservados.';
  }
  return 'Não foi possível concluir a operação. Seus dados foram preservados. Tente novamente.';
}

/** Presentation keeps decimal strings exact; identifiers never pass through Number. */
export function decimalLabel(value: string, minimumFraction = 0): string {
  const [whole = '0', raw = ''] = value.split('.');
  const fraction = raw.replace(/0+$/, '').padEnd(minimumFraction, '0');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (fraction ? `,${fraction}` : '');
}
export function decimalInput(value: string, signed = false): string {
  const clean = value.trim().replace(',', '.');
  if (!(signed ? /^-?(0|[1-9]\d{0,11})(\.\d{1,6})?$/ : /^(0|[1-9]\d{0,11})(\.\d{1,6})?$/).test(clean)) throw new Error('Informe números com até seis casas decimais, sem separador de milhar.');
  return clean;
}
export function decimalUnits(value: string): bigint {
  if (!/^-?\d+(\.\d{1,12})?$/.test(value)) throw new Error('Decimal inválido.');
  const normalized = value;
  const negative = normalized.startsWith('-');
  const [integer = '0', fraction = ''] = normalized.replace(/^-/, '').split('.');
  const amount = BigInt(integer) * 1000000000000n + BigInt(fraction.padEnd(12, '0'));
  return negative ? -amount : amount;
}
