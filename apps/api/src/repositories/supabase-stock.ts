import { createClient } from '@supabase/supabase-js';
import { isHabitualSuppliers } from '@erp/contracts';
import { isImportedProducts, isStockAlerts, isStockExpiry, isStockLedger, isStockLossPanel, isStockLossRegistrationContext, isStockLotTrace, isStockMealTrace } from '@erp/contracts';
import { isEntradaInput, isEntradaItemInput, isIsoDate, isProdutoInput, isRecord, isStockDecimal, isStockId, isStorageType, isText, productInputFields } from '@erp/contracts';
import type { CatalogProduct, Product, Receipt, ReceiptItem, StockBalance, StockContext } from '@erp/contracts';
import type { StockRuntimeEnv, StockSession } from './stock-repository.ts';
import { ApiError } from '../errors.ts';
import { isLossConfiguration } from '@erp/contracts';
import { isStockLossAttachment, isStockLossBatchResult } from '@erp/contracts';
import { isStockLossReport } from '@erp/contracts';
import { isMenuCategoryMargin, isMenuDraftDetail, isMenuDraftPage, isMenuDraftResult, isMenuForecast, isMenuForecastDetail, isMenuForecastWithMargins, isMenuForecastWithStock, isMenuGrade, isMenuMealDishes, isMenuPublication, isPublishedMenuPage } from '@erp/contracts';
import { isDishIngredients, isDishRecipe, isDishSearchPage } from '@erp/contracts';
import { isStockPeriod } from '@erp/contracts';
import { isInventoryCounted, isInventoryDetail, isInventoryIndicator, isInventoryList, isInventoryOpened } from '@erp/contracts';

function unavailable(): never { throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Serviço de estoque indisponível.'); }
function catalogProduct(value: unknown): CatalogProduct {
  if (!isRecord(value) || !isStockId(value.id) || !isStockId(value.revisao) || !isText(value.descricao, 200)
    || !isText(value.complemento, 200, true) || !isText(value.unidade_sigla, 100) || !isText(value.categoria_descricao, 200)
    || !isText(value.apresentacao_compra, 100) || !isStorageType(value.armazenamento)) unavailable();
  return { id: value.id, revisao: value.revisao, descricao: value.descricao, complemento: value.complemento,
    unidade_sigla: value.unidade_sigla, categoria_descricao: value.categoria_descricao,
    apresentacao_compra: value.apresentacao_compra, armazenamento: value.armazenamento };
}
function translate(error: { code?: string } | null, status: number): void {
  if (!error) return;
  if (status === 401) throw new ApiError(401, 'UNAUTHORIZED', 'Sessão inválida ou expirada.');
  switch (error.code) {
    case 'PT403':
    case '42501': throw new ApiError(403, 'ACCESS_DENIED', 'Você não tem permissão para esta operação.');
    case 'PT404': throw new ApiError(404, 'NOT_FOUND', 'Registro não encontrado nesta unidade.');
    case 'PT409':
    case '23505': throw new ApiError(409, 'STOCK_CONFLICT', 'Registro duplicado ou operação incompatível com o estado atual.');
    case 'PT412': throw new ApiError(412, 'PRECONDITION_FAILED', 'O produto foi alterado. Recarregue antes de salvar.');
    case 'PT422':
    case '23514':
    case '22003':
    case '22P02': throw new ApiError(422, 'INVALID_STOCK_INPUT', 'Revise os campos e as condições do recebimento.');
    default: unavailable();
  }
}
function product(value: unknown): Product {
  if (!isRecord(value)) unavailable();
  const input = Object.fromEntries(productInputFields.map(field => [field, value[field]]));
  if (!isProdutoInput(input) || !isStockId(value.id) || !isStockId(value.revisao)
    || !isText(value.unidade_sigla, 100) || !isText(value.categoria_descricao, 200)
    || typeof value.pode_excluir !== 'boolean' || (value.motivo_exclusao !== null && value.motivo_exclusao !== 'VINCULADO' && value.motivo_exclusao !== 'OUTRA_UNIDADE')
    || value.pode_excluir !== (value.motivo_exclusao === null)) unavailable();
  return { ...input, id: value.id, revisao: value.revisao, unidade_sigla: value.unidade_sigla, categoria_descricao: value.categoria_descricao, pode_excluir: value.pode_excluir, motivo_exclusao: value.motivo_exclusao };
}
function item(value: unknown): ReceiptItem {
  if (!isRecord(value)) unavailable();
  const input = {
    produto_id: value.produto_id, quantidade: value.quantidade, valor_unitario: value.valor_unitario,
    numero_lote: value.numero_lote, validade: value.validade, camara_id: value.camara_id,
    temperatura: value.temperatura, aspecto_embalagem: value.aspecto_embalagem,
    conformidade: value.conformidade, motivo: value.motivo,
  };
  if (!isEntradaItemInput(input) || !isStockId(value.id) || !isText(value.produto, 200)
    || !isText(value.unidade_medida, 100) || !isText(value.local, 200)) unavailable();
  return { ...input, id: value.id, produto: value.produto, unidade_medida: value.unidade_medida, local: value.local };
}
function receipt(value: unknown, unit: string): Receipt {
  if (!isRecord(value) || !Array.isArray(value.itens)) unavailable();
  const items = value.itens.map(item);
  const input = {
    data_entrada: value.data_entrada, fornecedor_id: value.fornecedor_id, numero_nf: value.numero_nf,
    total_nota: value.total_nota, observacoes: value.observacoes,
    itens: items.map(row => ({
      produto_id: row.produto_id, quantidade: row.quantidade, valor_unitario: row.valor_unitario,
      numero_lote: row.numero_lote, validade: row.validade, camara_id: row.camara_id,
      temperatura: row.temperatura, aspecto_embalagem: row.aspecto_embalagem, conformidade: row.conformidade, motivo: row.motivo,
    })),
  };
  if (!isEntradaInput(input) || !isStockId(value.id) || value.unidade_id !== unit || !isText(value.fornecedor, 200)
    || !isStockDecimal(value.total_itens, { calculated: true }) || typeof value.divergencia_aprovada !== 'boolean'
    || (value.estado !== 'RASCUNHO' && value.estado !== 'CONFIRMADA' && value.estado !== 'ESTORNADA')) unavailable();
  return { ...input, id: value.id, unidade_id: unit, fornecedor: value.fornecedor, total_itens: value.total_itens, estado: value.estado, divergencia_aprovada: value.divergencia_aprovada, itens: items };
}
function balance(value: unknown): StockBalance {
  if (!isRecord(value) || !isStockId(value.produto_id) || !isText(value.produto, 200)
    || !isText(value.unidade_medida, 100) || !isStockId(value.lote_id) || !isText(value.lote, 100)
    || (value.validade !== null && !isIsoDate(value.validade)) || !isStockId(value.camara_id) || !isText(value.local, 200)
    || !isStockDecimal(value.quantidade) || !isStockDecimal(value.valor_unitario)) unavailable();
  return {
    produto_id: value.produto_id, produto: value.produto, unidade_medida: value.unidade_medida,
    lote_id: value.lote_id, lote: value.lote, validade: value.validade, camara_id: value.camara_id,
    local: value.local, quantidade: value.quantidade, valor_unitario: value.valor_unitario,
  };
}
function context(value: unknown): StockContext {
  if (!isRecord(value) || !Array.isArray(value.medidas) || !Array.isArray(value.categorias)
    || !Array.isArray(value.fornecedores) || !Array.isArray(value.locais) || !isRecord(value.capacidades)) unavailable();
  const capabilities = value.capacidades;
  if (typeof capabilities.produto_escrever !== 'boolean' || typeof capabilities.produto_ciclo_vida !== 'boolean' || typeof capabilities.recebimento_escrever !== 'boolean' || typeof capabilities.divergencia_aprovar !== 'boolean') unavailable();
  return {
    medidas: value.medidas.map((row: unknown) => {
      if (!isRecord(row) || !isStockId(row.id) || !isText(row.sigla, 100) || !isText(row.descricao, 200)) unavailable();
      return { id: row.id, sigla: row.sigla, descricao: row.descricao };
    }),
    categorias: value.categorias.map((row: unknown) => {
      if (!isRecord(row) || !isStockId(row.id) || !isText(row.descricao, 200) || !isStorageType(row.armazenamento_padrao)) unavailable();
      return { id: row.id, descricao: row.descricao, armazenamento_padrao: row.armazenamento_padrao };
    }),
    fornecedores: value.fornecedores.map((row: unknown) => {
      if (!isRecord(row) || !isStockId(row.id) || !isText(row.razao_social, 200)) unavailable();
      return { id: row.id, razao_social: row.razao_social };
    }),
    locais: value.locais.map((row: unknown) => {
      if (!isRecord(row) || !isStockId(row.id) || !isText(row.nome, 200) || !isStorageType(row.tipo)) unavailable();
      return { id: row.id, nome: row.nome, tipo: row.tipo };
    }),
    capacidades: { produto_escrever: capabilities.produto_escrever, produto_ciclo_vida: capabilities.produto_ciclo_vida, recebimento_escrever: capabilities.recebimento_escrever, divergencia_aprovar: capabilities.divergencia_aprovar,
      ...(typeof capabilities.perdas_consolidar === 'boolean' ? { perdas_consolidar: capabilities.perdas_consolidar } : {}) },
  };
}

/** Uma sessão de estoque por requisição; Bearer e RLS reais, sem chave administrativa. */
export function createSupabaseStockSession(env: StockRuntimeEnv, token: string, fetcher: typeof fetch = fetch): StockSession {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY?.startsWith('sb_publishable_')) unavailable();
  let url: URL;
  try { url = new URL(env.SUPABASE_URL); } catch { unavailable(); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') unavailable();
  const client = createClient(url.origin, env.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) => fetcher(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000) }),
    },
  });
  async function operation(unit: string, action: string, data: object, rpc = 'estoque_operacao'): Promise<Record<string, unknown>> {
    const result = await client.schema('erp').rpc(rpc, { p_unidade: unit, p_acao: action, p_dados: data });
    translate(result.error, result.status);
    if (!isRecord(result.data)) unavailable();
    return result.data;
  }
  return {
    async authenticate() {
      const { data, error } = await client.auth.getUser(token);
      if (error && (!error.status || error.status >= 500)) unavailable();
      if (error || !data.user || data.user.is_anonymous || data.user.aud !== 'authenticated') throw new ApiError(401, 'UNAUTHORIZED', 'Sessão inválida ou expirada.');
    },
    repository: {
      async versionDishRecipe(unit, id, input) {
        const response = await client.schema('erp').rpc('prato_ficha_web', { p_unidade: unit, p_acao: 'versionar', p_dados: { ...input, id } });
        if (response.error?.code === 'PT412') throw new ApiError(412, 'PRECONDITION_FAILED', 'A ficha técnica mudou. Consulte a versão mais recente.');
        translate(response.error, response.status);
        const result = response.data;
        if (!isDishRecipe(result) || result.id !== id || BigInt(result.numero) !== BigInt(input.numero) + 1n) unavailable();
        return result;
      },
      async searchDishes(unit, query) {
        const result = await operation(unit, 'listar', query, 'prato_ficha_web');
        if (!isDishSearchPage(result, query)) unavailable();
        return result;
      },
      async dishIngredients(unit, query) {
        const result = await operation(unit, 'insumos', { q: query }, 'prato_ficha_web');
        if (!isDishIngredients(result)) unavailable();
        return result;
      },
      async createDishRecipe(unit, input) {
        const result = await operation(unit, 'criar', input, 'prato_ficha_web');
        if (!isDishRecipe(result) || result.numero !== 1) unavailable();
        return result;
      },
      async dishRecipe(unit, id, version) {
        const result = await operation(unit, 'ler', { id, ...(version ? { numero: version } : {}) }, 'prato_ficha_web');
        if (!isDishRecipe(result) || result.id !== id || (version && String(result.numero) !== version)) unavailable();
        return result;
      },
      async editMenuEstimates(unit, version, changes) {
        const result = await client.schema('erp').rpc('cardapio_editar_estimativas', { p_unidade: unit, p_versao: version, p_dados: changes });
        if (result.error?.code === '23503') throw new ApiError(409, 'CONFLICT', 'Remova os pratos vinculados antes de retirar a refeição.');
        translate(result.error, result.status);
        if (!isMenuDraftDetail(result.data, version)) unavailable();
        return result.data;
      },
      async menuMealDishes(unit, version, input) {
        const result = await client.schema('erp').rpc('cardapio_pratos', { p_unidade: unit, p_versao: version, p_dados: input });
        if (result.error?.code === 'PT412') throw new ApiError(412, 'PRECONDITION_FAILED', 'O rascunho mudou. Recarregue antes de salvar.');
        translate(result.error, result.status);
        if (!isMenuMealDishes(result.data)) unavailable();
        return result.data;
      },
      async stockPeriod(unit, input) {
        const result = await client.schema('erp').rpc('estoque_periodo_operacao', { p_unidade: unit, p_dados: input });
        translate(result.error, result.status);
        if (!isStockPeriod(result.data, input.mes)) unavailable();
        return result.data;
      },
      async menuDrafts(unit, cursor) {
        const result = await client.schema('erp').rpc('cardapio_consultar_rascunhos', { p_unidade: unit, p_versao: null, p_antes: cursor ?? null });
        translate(result.error, result.status);
        if (!isMenuDraftPage(result.data, cursor)) unavailable();
        return result.data;
      },
      async publishMenu(unit, version, input) {
        const result = await client.schema('erp').rpc('cardapio_publicar', { p_unidade: unit, p_versao: version, p_dados: input });
        translate(result.error, result.status);
        if (!isMenuPublication(result.data, version)) unavailable();
        return result.data;
      },
      async menuForecast(unit, version) {
        const result = await client.schema('erp').rpc('cardapio_previsao_insumos', { p_unidade: unit, p_versao: version });
        translate(result.error, result.status);
        if (!isMenuForecast(result.data, version)) unavailable();
        return result.data;
      },
      async menuForecastWithStock(unit, version, margins) {
        const operation = margins ? 'cardapio_previsao_com_margens' : 'cardapio_previsao_saldo_atual';
        const validate = margins ? isMenuForecastWithMargins : isMenuForecastWithStock;
        const result = await client.schema('erp').rpc(operation, { p_unidade: unit, p_versao: version });
        translate(result.error, result.status);
        if (!validate(result.data, version)) unavailable();
        return result.data;
      },
      async menuCategoryMargin(unit, category, input) {
        const result = await client.schema('erp').rpc('cardapio_margem_categoria', {
          p_unidade: unit, p_categoria: category, p_dados: input ?? null,
        });
        translate(result.error, result.status);
        if (!isMenuCategoryMargin(result.data, category)) unavailable();
        return result.data;
      },
      async menuForecastDetail(unit, version, product, measure) {
        const result = await client.schema('erp').rpc('cardapio_previsao_detalhe', {
          p_unidade: unit, p_versao: version, p_produto: product, p_medida: measure,
        });
        translate(result.error, result.status);
        if (!isMenuForecastDetail(result.data, version, product, measure)) unavailable();
        return result.data;
      },
      async lotTrace(unit, lot) {
        const result = await client.schema('erp').rpc('estoque_rastrear_lote', { p_unidade: unit, p_lote: lot });
        translate(result.error, result.status);
        if (!isStockLotTrace(result.data, lot)) unavailable();
        return result.data;
      },
      async mealTrace(unit, meal) {
        const result = await client.schema('erp').rpc('estoque_rastrear_refeicao', {
          p_unidade: unit, p_data: meal.data, p_tipo: meal.tipo_refeicao,
        });
        translate(result.error, result.status);
        if (!isStockMealTrace(result.data, meal.data, meal.tipo_refeicao)) unavailable();
        return result.data;
      },
      async publishedMenus(unit, cursor) {
        const result = await client.schema('erp').rpc('cardapio_listar_publicados', { p_unidade: unit, p_antes: cursor ?? null });
        translate(result.error, result.status);
        if (!isPublishedMenuPage(result.data, cursor)) unavailable();
        return result.data;
      },
      async menuDraft(unit, version) {
        const result = await client.schema('erp').rpc('cardapio_consultar_rascunhos', { p_unidade: unit, p_versao: version, p_antes: null });
        translate(result.error, result.status);
        if (!isMenuDraftDetail(result.data, version)) unavailable();
        return result.data;
      },
      async menuGrade(unit, period) {
        const result = await operation(unit, 'grade', period, 'cardapio_planejamento');
        if (!isMenuGrade(result, period)) unavailable();
        return result;
      },
      async createMenuDraft(unit, input) {
        const result = await operation(unit, 'criar', input, 'cardapio_planejamento');
        if (!isMenuDraftResult(result)) unavailable();
        return result;
      },
      async lossReport(unit, query) {
        const result = await operation(unit, 'listar', query, 'estoque_perdas_relatorio');
        if (!isStockLossReport(result, unit, query)) unavailable();
        return result;
      },
      async registerLossBatch(unit, input) {
        const result = await client.schema('erp').rpc('perda_registrar_lote', { p_unidade: unit, p_dados: input });
        translate(result.error, result.status);
        if (!isStockLossBatchResult(result.data, input.itens.length)) unavailable();
        return result.data;
      },
      async lossAttachment(unit, id) {
        const result = await client.schema('erp').rpc('perda_anexo_consultar', { p_unidade: unit, p_perda: id });
        translate(result.error, result.status);
        if (!isStockLossAttachment(result.data)) unavailable();
        return result.data;
      },
      async lossConfiguration(change) {
        const result = await client.schema('erp').rpc('perda_configuracao', { p_dados: change ?? null });
        translate(result.error, result.status);
        if (!isLossConfiguration(result.data)) unavailable();
        return result.data;
      },
      async lossRegistrationContext(unit) {
        const result = await client.schema('erp').rpc('perda_registro_web', { p_unidade: unit, p_dados: null });
        translate(result.error, result.status);
        if (!isStockLossRegistrationContext(result.data, unit)) unavailable();
        return result.data;
      },
      async registerLoss(unit, input) {
        const result = await client.schema('erp').rpc('perda_registro_web', { p_unidade: unit, p_dados: input });
        translate(result.error, result.status);
        if (!isRecord(result.data) || !isStockId(result.data.id)) unavailable();
        return { id: result.data.id };
      },
      async pendingLosses(unit) {
        const result = await client.schema('erp').rpc('perda_painel', { p_unidade: unit, p_perda: null, p_decisao: null });
        translate(result.error, result.status);
        if (!isStockLossPanel(result.data, unit)) unavailable();
        return result.data;
      },
      async reviewLoss(unit, id, decision) {
        const result = await client.schema('erp').rpc('perda_painel', { p_unidade: unit, p_perda: id, p_decisao: decision });
        translate(result.error, result.status);
        if (!isRecord(result.data) || result.data.id !== id || result.data.estado !== decision) unavailable();
        return { id, estado: decision };
      },
      async importedProducts(unit,query){const result=await operation(unit,'listar',query,'produto_importado_operacao');if(!isImportedProducts(result))unavailable();return result;},
      async completeImportedProduct(unit,id,input){const result=await operation(unit,'concluir',{id,produto:input},'produto_importado_operacao');return{produto:product(result.produto)};},
      async context(unit) { return context(await operation(unit, 'contexto', {})); },
      async habitualSuppliers(unit, id, input) {
        const result = await client.schema('erp').rpc('produto_fornecedores_habituais', { p_unidade: unit, p_produto: id, p_dados: input });
        if (result.error?.code === 'PT422') throw new ApiError(422, 'INVALID_STOCK_INPUT', 'Confira os fornecedores selecionados.');
        translate(result.error, result.status);
        if (!isHabitualSuppliers(result.data) || result.data.produto_id !== id) unavailable();
        return result.data;
      },
      async openInventory(unit, key, input) {
        const result = await client.schema('erp').rpc('inventario_abrir', { p_unidade: unit, p_chave: key, p_dados: input });
        translate(result.error, result.status);
        if (!isInventoryOpened(result.data)) unavailable();
        return result.data;
      },
      async countInventory(unit, id, input) {
        const result = await client.schema('erp').rpc('inventario_contar', { p_unidade: unit, p_inventario: id, p_dados: input });
        if (result.error?.code === 'PT412') throw new ApiError(412, 'PRECONDITION_FAILED', 'O inventário mudou. Atualize a revisão antes de contar.');
        if (result.error?.code === 'PT409') throw new ApiError(409, 'STOCK_CONFLICT', 'A posição mudou e exige nova referência e contagem.');
        translate(result.error, result.status);
        if (!isInventoryCounted(result.data) || result.data.inventario_id !== id) unavailable();
        return result.data;
      },
      async readInventory(unit, id, offset) {
        const result = await client.schema('erp').rpc('inventario_consultar', { p_unidade: unit, p_inventario: id, p_offset: offset });
        translate(result.error, result.status);
        if (id === null && isInventoryList(result.data)) return result.data;
        if (id !== null && isInventoryDetail(result.data) && result.data.inventario_id === id) return result.data;
        return unavailable();
      },
      async approveInventory(unit, id, revision) {
        const result = await client.schema('erp').rpc('inventario_aprovar', { p_unidade: unit, p_inventario: id, p_revisao: revision });
        if (result.error?.code === 'PT412') throw new ApiError(412, 'PRECONDITION_FAILED', 'Inventário desatualizado. Revise os dados novamente.');
        if (result.error?.code === 'PT409') throw new ApiError(409, 'STOCK_CONFLICT', 'Confira se há contagens pendentes ou posições que exigem recontagem.');
        translate(result.error, result.status);
        if (!isInventoryCounted(result.data) || result.data.inventario_id !== id) unavailable();
        return result.data;
      },
      async inventoryIndicator(unit, id, offset) {
        const result = await client.schema('erp').rpc('inventario_indicador', { p_unidade: unit, p_inventario: id, p_offset: offset });
        translate(result.error, result.status);
        if (!isInventoryIndicator(result.data) || result.data.inventario_id !== id) unavailable();
        return result.data;
      },
      async availableProducts(unit, query) {
        const result = await operation(unit, 'disponiveis', query, 'catalogo_unidade');
        if (!Array.isArray(result.produtos) || result.produtos.length > 50 || !Number.isSafeInteger(result.total) || (result.total as number) < 0) unavailable();
        return { produtos: result.produtos.map(catalogProduct), total: result.total as number };
      },
      async linkProduct(unit, id, input) {
        const result = await operation(unit, 'vincular', { ...input, id }, 'catalogo_unidade');
        const saved = product(result.produto);
        if (saved.id !== id) unavailable();
        return { produto: saved };
      },
      async products(unit, query) {
        const result = await operation(unit, 'produtos', query);
        if (!Array.isArray(result.produtos) || result.produtos.length > 50 || typeof result.total !== 'number' || !Number.isSafeInteger(result.total) || result.total < 0) unavailable();
        return { produtos: result.produtos.map(product), total: result.total };
      },
      async saveProduct(unit, input, id, revision) {
        const result = await operation(unit, 'produto_salvar', id === undefined ? input : { ...input, id, revisao: revision });
        const saved = product(result.produto);
        if (id !== undefined && saved.id !== id) unavailable();
        return { produto: saved };
      },
      async receipts(unit) {
        const result = await operation(unit, 'entradas', {});
        if (!Array.isArray(result.entradas) || result.entradas.length > 50) unavailable();
        return { entradas: result.entradas.map(row => receipt(row, unit)) };
      },
      async setProductStatus(unit, id, revision, status) {
        const result = await operation(unit, 'status', { id, revisao: revision, status }, 'produto_ciclo_operacao');
        const saved = product(result.produto);
        if (saved.id !== id) unavailable();
        return { produto: saved };
      },
      async deleteProduct(unit, id, revision) {
        const result = await operation(unit, 'excluir', { id, revisao: revision }, 'produto_ciclo_operacao');
        if (result.excluida !== true) unavailable();
        return { excluida: true };
      },
      async createReceipt(unit, input) {
        const result = await operation(unit, 'entrada_criar', input);
        return { entrada: receipt(result.entrada, unit) };
      },
      async confirmReceipt(unit, id, key) {
        const result = await operation(unit, 'entrada_confirmar', { id, chave: key });
        const saved = receipt(result.entrada, unit);
        if (saved.id !== id) unavailable();
        return { entrada: saved };
      },
      async approveReceipt(unit, id, reason) {
        const result = await operation(unit, 'entrada_aprovar_divergencia', { id, motivo: reason });
        const saved = receipt(result.entrada, unit);
        if (saved.id !== id) unavailable();
        return { entrada: saved };
      },
      async balances(unit) {
        const result = await operation(unit, 'saldos', {});
        if (!Array.isArray(result.saldos)) unavailable();
        return { saldos: result.saldos.map(balance) };
      },
      async ledger(unit, query) {
        const { exportar, ...filters } = query;
        const result = await operation(unit, exportar ? 'exportar' : 'listar', filters, 'estoque_extrato');
        if (!isStockLedger(result, unit, query)) unavailable();
        return result;
      },
      async expiry(unit) {
        const result = await operation(unit, 'listar', {}, 'estoque_vencimentos');
        if (!isStockExpiry(result, unit)) unavailable();
        return result;
      },
      async alerts(unit) {
        const result = await operation(unit, 'listar', {}, 'estoque_alertas');
        if (!isStockAlerts(result, unit)) unavailable();
        return result;
      },
    },
  };
}
