import { readJson } from './read-json.ts';
import { isHabitualSuppliersInput } from '@erp/contracts';
import { isInventoryCountInput, isInventoryOpeningInput, isInventoryRefreshInput } from '@erp/contracts';
import { isStockLossReportQuery } from '@erp/contracts';
import { isStockPeriodChange, isStockPeriodMonth } from '@erp/contracts';
import { isMenuCategoryMarginInput, isMenuDishChange, isMenuDraft, isMenuEstimateChanges, isMenuMeal, isMenuPeriod, isMenuPublicationInput } from '@erp/contracts';
import { isDishRecipeInput, isDishRecipeVersionInput, isDishSearchQuery } from '@erp/contracts';
import { hasExactFields, isEntradaInput, isProductLinkInput, isProdutoInput, isRecord, isStockId, isText } from '@erp/contracts';
import { isStockLedgerFilters, isStockLossDecision, isStockLossRegistration, isStockLossBatchRegistration, stockLossAttachmentMaxBytes } from '@erp/contracts';
import type { ProductQuery, ProductResult, StockLedgerQuery } from '@erp/contracts';
import { ApiError } from '../errors.ts';
import { StockService } from '../services/stock-service.ts';
import type { StockRuntimeEnv, StockSessionFactory } from '../repositories/stock-repository.ts';


function invalid(): never { throw new ApiError(422, 'INVALID_STOCK_INPUT', 'Revise os campos informados.'); }
function reply(value: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}
function productReply(value: ProductResult, status = 200): Response {
  return reply(value, status, { ETag: `"prod-${value.produto.id}-${value.produto.revisao}"`, 'Cache-Control': 'no-store, no-transform' });
}
function methodDenied(allow: string, head: boolean): Response {
  const response = reply({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Método não permitido.' } }, 405, { Allow: allow });
  return head ? new Response(null, response) : response;
}
function productQuery(url: URL): ProductQuery {
  for (const key of url.searchParams.keys()) {
    if (!['q', 'status', 'offset'].includes(key) || url.searchParams.getAll(key).length !== 1) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
  }
  const q = url.searchParams.get('q') ?? '';
  const status = url.searchParams.get('status') ?? 'ATIVO';
  const offset = url.searchParams.get('offset') ?? '0';
  if (q.length > 200 || !['ATIVO', 'INATIVO'].includes(status) || !/^(0|[1-9]\d{0,9})$/.test(offset) || Number(offset) > 2147483647) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
  return { q, status: status as ProductQuery['status'], offset: Number(offset) };
}

function ledgerQuery(url: URL): StockLedgerQuery {
  const error = new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
  for (const key of url.searchParams.keys()) {
    if (url.searchParams.getAll(key).length !== 1) throw error;
  }
  const { offset = '0', exportar, ...filters } = Object.fromEntries(url.searchParams);
  if (!isStockLedgerFilters(filters) || !/^(0|[1-9]\d{0,9})$/.test(offset) || Number(offset) > 2147483647
    || (exportar !== undefined && (exportar !== '1' || offset !== '0'))) throw error;
  return { ...filters, offset: Number(offset), exportar: exportar === '1' };
}

export async function stockController(request: Request, env: StockRuntimeEnv, unit: string, route: string, factory: StockSessionFactory): Promise<Response> {
  const importedCompletion=/^produtos-importados\/([^/]+)\/concluir$/.exec(route);
  const productEdit = route === 'produtos/disponiveis' ? null : /^produtos\/([^/]+)$/.exec(route);
  const productLink = /^produtos\/([^/]+)\/vinculo$/.exec(route);
  const productStatus = /^produtos\/([^/]+)\/status$/.exec(route);
  const productSuppliers = /^produtos\/([^/]+)\/fornecedores-habituais$/.exec(route)?.[1];
  const confirmation = /^entradas\/([^/]+)\/(confirmar|aprovar-divergencia)$/.exec(route);
  const lossReview = /^estoque\/perdas\/([^/]+)\/revisao$/.exec(route)?.[1];
  const lossRegistration = route === 'estoque/perdas/registro';
  const lossBatch = route === 'estoque/perdas/lote';
  const lossAttachment = /^estoque\/perdas\/([^/]+)\/anexo$/.exec(route)?.[1];
  const menu = route === 'cardapios/rascunho';
  const menuVersion = /^cardapios\/rascunhos\/([^/]+)$/.exec(route)?.[1];
  const menuDishes = /^cardapios\/rascunhos\/([^/]+)\/pratos$/.exec(route)?.[1];
  const menuPublication = /^cardapios\/rascunhos\/([^/]+)\/publicar$/.exec(route)?.[1];
  const menuForecast = /^cardapios\/publicados\/([^/]+)\/previsao$/.exec(route)?.[1];
  const menuMargin = /^cardapios\/margens\/([^/]+)$/.exec(route)?.[1];
  const stockPeriod = route === 'estoque/periodo';
  const inventory = route === 'estoque/inventarios';
  const inventoryDetail = /^estoque\/inventarios\/([^/]+)$/.exec(route)?.[1];
  const inventoryCount = /^estoque\/inventarios\/([^/]+)\/contagens$/.exec(route)?.[1];
  const inventoryApproval = /^estoque\/inventarios\/([^/]+)\/aprovar$/.exec(route)?.[1];
  const inventoryIndicator = /^estoque\/inventarios\/([^/]+)\/divergencias$/.exec(route)?.[1];
  const dish = /^pratos\/([^/]+)$/.exec(route)?.[1];
  const dishVersions = /^pratos\/([^/]+)\/versoes$/.exec(route)?.[1];
  const allow = menuMargin || menuVersion || menuDishes || stockPeriod || productSuppliers ? 'GET, PATCH' : productEdit ? 'PATCH, DELETE' : confirmation || productLink || productStatus || importedCompletion || lossReview || lossBatch || dishVersions || menuPublication ? 'POST' : route === 'produtos' || route === 'entradas' || route === 'pratos' || lossRegistration || menu ? 'GET, POST' : 'GET';
  const allowed = inventory ? 'GET, POST' : inventoryCount ? 'POST, PATCH' : inventoryApproval ? 'POST' : allow;
  if (!allowed.split(', ').includes(request.method)) return methodDenied(allowed, request.method === 'HEAD');
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new ApiError(401, 'UNAUTHORIZED', 'Informe uma sessão válida.');
  if (!isStockId(unit) || (productEdit && !isStockId(productEdit[1])) || (productLink && !isStockId(productLink[1])) || (productStatus && !isStockId(productStatus[1])) || (confirmation && !isStockId(confirmation[1]))) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
  const session = factory(env, token);
  await session.authenticate();
  const service = new StockService(session.repository);
  if (productSuppliers) {
    if (!isStockId(productSuppliers)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    if (new URL(request.url).search) invalid();
    const raw = request.method === 'PATCH' ? await readJson(request) : null;
    const input = request.method === 'GET' ? null : isHabitualSuppliersInput(raw) ? raw : invalid();
    if (!session.repository.habitualSuppliers) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Vínculos de fornecedores indisponíveis.');
    return reply(await session.repository.habitualSuppliers(unit, productSuppliers, input));
  }
  if (menuMargin) {
    if (!isStockId(menuMargin)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    if (new URL(request.url).searchParams.size) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    const operation = session.repository.menuCategoryMargin;
    if (!operation) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Margem indisponível.');
    if (request.method === 'GET') return reply(await operation(unit, menuMargin));
    const input = await readJson(request);
    if (!isMenuCategoryMarginInput(input)) invalid();
    return reply(await operation(unit, menuMargin, input));
  }
  if (menuForecast) {
    if (!isStockId(menuForecast)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    const query = new URL(request.url).searchParams;
    const product = query.get('produto');
    const measure = query.get('medida');
    if (query.size === 2 && isStockId(product) && isStockId(measure)) {
      if (!session.repository.menuForecastDetail) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Detalhe indisponível.');
      return reply(await session.repository.menuForecastDetail(unit, menuForecast, product, measure));
    }
    if (query.size === 2 && query.get('saldo') === '1' && query.get('margens') === '1') {
      if (!session.repository.menuForecastWithStock) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Previsão indisponível.');
      return reply(await session.repository.menuForecastWithStock(unit, menuForecast, true));
    }
    if (query.size && (query.size !== 1 || query.get('saldo') !== '1')) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    const forecast = query.has('saldo') ? session.repository.menuForecastWithStock : session.repository.menuForecast;
    if (!forecast) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Previsão indisponível.');
    return reply(await forecast(unit, menuForecast));
  }
  if (menuPublication) {
    if (!isStockId(menuPublication)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    if (new URL(request.url).search) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    const input = await readJson(request);
    if (!isMenuPublicationInput(input)) invalid();
    if (!session.repository.publishMenu) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Publicação indisponível.');
    return reply(await session.repository.publishMenu(unit, menuPublication, input));
  }
  if ((inventory || inventoryDetail || inventoryIndicator) && request.method === 'GET') {
    const id = inventoryDetail ?? inventoryIndicator ?? null;
    if (id !== null && !isStockId(id)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    const query = new URL(request.url).searchParams;
    const offset = query.get('offset') ?? '0';
    if ((query.size && (query.size !== 1 || !query.has('offset'))) || !/^(0|[1-9]\d{0,9})$/.test(offset)
      || Number(offset) > 2147483647) invalid();
    if (inventoryIndicator) {
      if (!session.repository.inventoryIndicator) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Relatório de inventário indisponível.');
      return reply(await session.repository.inventoryIndicator(unit, inventoryIndicator, Number(offset)));
    }
    if (!session.repository.readInventory) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Consulta de inventário indisponível.');
    return reply(await session.repository.readInventory(unit, id, Number(offset)));
  }
  if (inventoryApproval) {
    if (!isStockId(inventoryApproval)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    const input = await readJson(request);
    if (new URL(request.url).search || !isRecord(input) || !hasExactFields(input, ['revisao']) || !isStockId(input.revisao)) invalid();
    if (!session.repository.approveInventory) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Aprovação de inventário indisponível.');
    return reply(await session.repository.approveInventory(unit, inventoryApproval, input.revisao));
  }
  if (inventoryCount) {
    if (!isStockId(inventoryCount)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    const input = await readJson(request);
    if (new URL(request.url).search) invalid();
    const payload = request.method === 'PATCH'
      ? (isInventoryRefreshInput(input) ? input : invalid())
      : (isInventoryCountInput(input) ? input : invalid());
    if (!session.repository.countInventory) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Contagem de inventário indisponível.');
    return reply(await session.repository.countInventory(unit, inventoryCount, payload));
  }
  if (inventory) {
    const body = await readJson(request);
    if (!isRecord(body)) invalid();
    const { chave: key, ...input } = body;
    if (new URL(request.url).search || typeof key !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)
      || !isInventoryOpeningInput(input)) invalid();
    if (!session.repository.openInventory) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Abertura de inventário indisponível.');
    return reply(await session.repository.openInventory(unit, key, input), 201);
  }
  if (stockPeriod) {
    const query = new URL(request.url).searchParams;
    if (!session.repository.stockPeriod) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Período de estoque indisponível.');
    if (request.method === 'PATCH') {
      if (query.size !== 0) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
      const input = await readJson(request);
      if (!isStockPeriodChange(input)) invalid();
      return reply(await session.repository.stockPeriod(unit, input));
    }
    const mes = query.get('mes');
    if (query.size !== 1 || !isStockPeriodMonth(mes)) throw new ApiError(400, 'INVALID_QUERY', 'Competência inválida.');
    return reply(await session.repository.stockPeriod(unit, { mes }));
  }
  if (dishVersions) {
    if (!isStockId(dishVersions)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    if (new URL(request.url).search) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    const input = await readJson(request, 1024 * 1024);
    if (!isDishRecipeVersionInput(input)) invalid();
    if (!session.repository.versionDishRecipe) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Versionamento indisponível.');
    return reply(await session.repository.versionDishRecipe(unit, dishVersions, input), 201);
  }
  if (dish || route === 'pratos') {
    const params = new URL(request.url).searchParams;
    if (route === 'pratos') {
      if (request.method === 'GET') {
        const query = { q: '', ...Object.fromEntries(params) };
        if (params.size !== new Set(params.keys()).size || !isDishSearchQuery(query)) throw new ApiError(400, 'INVALID_QUERY', 'Busca inválida.');
        if (!session.repository.searchDishes) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Consulta de pratos indisponível.');
        return reply(await session.repository.searchDishes(unit, query));
      }
      if (params.size) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
      const input = await readJson(request, 1024 * 1024);
      if (!isDishRecipeInput(input)) invalid();
      if (!session.repository.createDishRecipe) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Cadastro de pratos indisponível.');
      return reply(await session.repository.createDishRecipe(unit, input), 201);
    }
    if (dish === 'insumos') {
      const query = params.get('q') ?? '';
      if ((params.size && (params.size !== 1 || !params.has('q'))) || query.length > 200) {
        throw new ApiError(400, 'INVALID_QUERY', 'Busca inválida.');
      }
      if (!session.repository.dishIngredients) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Consulta de insumos indisponível.');
      return reply(await session.repository.dishIngredients(unit, query));
    }
    if (!isStockId(dish)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    const version = params.get('numero') ?? undefined;
    if (params.size && (params.size !== 1 || !isStockId(version))) throw new ApiError(400, 'INVALID_QUERY', 'Versão inválida.');
    if (!session.repository.dishRecipe) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Ficha técnica indisponível.');
    return reply(await session.repository.dishRecipe(unit, dish, version));
  }
  if (menuDishes) {
    if (!isStockId(menuDishes)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    const params = new URL(request.url).searchParams;
    const operation = session.repository.menuMealDishes;
    if (!operation) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Pratos da refeição indisponíveis.');
    if (request.method === 'PATCH') {
      if (params.size) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
      const change = await readJson(request);
      if (!isMenuDishChange(change)) invalid();
      return reply(await operation(unit, menuDishes, change));
    }
    const meal = Object.fromEntries(params);
    if (params.size !== 2 || !isMenuMeal(meal)) throw new ApiError(400, 'INVALID_QUERY', 'Refeição inválida.');
    return reply(await operation(unit, menuDishes, meal));
  }
  if (menuVersion || route === 'cardapios/rascunhos' || route === 'cardapios/publicados') {
    const params = new URL(request.url).searchParams;
    if (menuVersion) {
      if (!isStockId(menuVersion)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
      if (params.size) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
      if (request.method === 'PATCH') {
        const changes = await readJson(request);
        if (!isMenuEstimateChanges(changes)) invalid();
        if (!session.repository.editMenuEstimates) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Edição de rascunho indisponível.');
        return reply(await session.repository.editMenuEstimates(unit, menuVersion, changes));
      }
      if (!session.repository.menuDraft) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Rascunho indisponível.');
      return reply(await session.repository.menuDraft(unit, menuVersion));
    }
    const cursor = params.get('antes') ?? undefined;
    if (params.size && (params.size !== 1 || !isStockId(cursor))) throw new ApiError(400, 'INVALID_QUERY', 'Cursor inválido.');
    const list = route === 'cardapios/publicados' ? session.repository.publishedMenus : session.repository.menuDrafts;
    if (!list) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Consulta de cardápios indisponível.');
    return reply(await list(unit, cursor));
  }
  if (menu) {
    const params = new URL(request.url).searchParams;
    if (request.method === 'GET') {
      const query = Object.fromEntries(params);
      if (params.size !== Object.keys(query).length || !isMenuPeriod(query)) throw new ApiError(400, 'INVALID_QUERY', 'Período inválido.');
      const grade = session.repository.menuGrade;
      if (!grade) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Grade de cardápio indisponível.');
      return reply(await grade(unit, query));
    }
    if (params.size) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    const input = await readJson(request);
    if (!isMenuDraft(input)) invalid();
    const createDraft = session.repository.createMenuDraft;
    if (!createDraft) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Rascunho de cardápio indisponível.');
    return reply(await createDraft(unit, input), 201);
  }
  if (route === 'estoque/relatorio-perdas') {
    const params = new URL(request.url).searchParams;
    const query = Object.fromEntries(params);
    if (params.size !== Object.keys(query).length || !isStockLossReportQuery(query)) throw new ApiError(400, 'INVALID_QUERY', 'Período ou filtros inválidos.');
    const report = session.repository.lossReport;
    if (!report) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Relatório de perdas indisponível.');
    return reply(await report(unit, query));
  }
  if (lossAttachment) {
    if (new URL(request.url).search) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    if (!isStockId(lossAttachment)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    const readAttachment = session.repository.lossAttachment;
    if (!readAttachment) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Consulta de anexos indisponível.');
    const result = await readAttachment(unit, lossAttachment);
    const data = Uint8Array.from(atob(result.base64), character => character.charCodeAt(0));
    const extension = result.mime === 'image/jpeg' ? 'jpg' : 'png';
    return new Response(data, { headers: {
      'Cache-Control': 'no-store', 'Content-Type': result.mime, 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="perda-${lossAttachment}.${extension}"`,
    } });
  }
  if (lossRegistration || lossBatch) {
    if (new URL(request.url).search) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    if (request.method === 'GET') return reply(await service.lossRegistrationContext(unit));
    const input = await readJson(request, 4 * Math.ceil(stockLossAttachmentMaxBytes / 3) + 65536);
    if (lossBatch) {
      if (!isStockLossBatchRegistration(input)) invalid();
      const registerBatch = session.repository.registerLossBatch;
      if (!registerBatch) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Registro de perdas em lote indisponível.');
      return reply(await registerBatch(unit, input), 201);
    }
    if (!isStockLossRegistration(input)) invalid();
    return reply(await service.registerLoss(unit, input), 201);
  }
  if (route === 'estoque/perdas' || lossReview) {
    if (new URL(request.url).search) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    if (!lossReview) return reply(await service.pendingLosses(unit));
    if (!isStockId(lossReview)) throw new ApiError(400, 'INVALID_ID', 'Identificador inválido.');
    const input = await readJson(request);
    if (!isRecord(input) || !hasExactFields(input, ['estado']) || !isStockLossDecision(input.estado)) invalid();
    return reply(await service.reviewLoss(unit, lossReview, input.estado));
  }
  if(route==='produtos-importados'){
    const url=new URL(request.url);if(url.searchParams.has('status'))throw new ApiError(400,'INVALID_QUERY','Filtros inválidos.');
    const {q,offset}=productQuery(url);return reply(await service.importedProducts(unit,{q,offset}));
  }
  if(importedCompletion){if(!isStockId(importedCompletion[1])||new URL(request.url).search)throw new ApiError(400,'INVALID_ID','Identificador inválido.');const input=await readJson(request);if(!isProdutoInput(input))invalid();return productReply(await service.completeImportedProduct(unit,importedCompletion[1],input));}
  if (route === 'produtos/disponiveis') {
    const url = new URL(request.url);
    if (url.searchParams.has('status')) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    const { q, offset } = productQuery(url);
    return reply(await service.availableProducts(unit, { q, offset }));
  }
  if (route === 'estoque/contexto') return reply(await service.context(unit));
  if (route === 'estoque/saldos') return reply(await service.balances(unit));
  if (route === 'estoque/extrato') return reply(await service.ledger(unit, ledgerQuery(new URL(request.url))));
  if (route === 'estoque/rastreabilidade') {
    const query = new URL(request.url).searchParams;
    const meal = Object.fromEntries(query);
    if (query.size === 2 && isMenuMeal(meal)) {
      if (!session.repository.mealTrace) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Rastreabilidade indisponível.');
      return reply(await session.repository.mealTrace(unit, meal));
    }
    const lot = query.get('lote');
    if (query.size !== 1 || !isStockId(lot)) throw new ApiError(400, 'INVALID_QUERY', 'Selecione um lote válido.');
    if (!session.repository.lotTrace) throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Rastreabilidade indisponível.');
    return reply(await session.repository.lotTrace(unit, lot));
  }
  if (route === 'estoque/vencimentos' || route === 'estoque/alertas') {
    if (new URL(request.url).search) throw new ApiError(400, 'INVALID_QUERY', 'Filtros inválidos.');
    return reply(route === 'estoque/alertas' ? await service.alerts(unit) : await service.expiry(unit));
  }
  if (route === 'produtos' && request.method === 'GET') return reply(await service.products(unit, productQuery(new URL(request.url))));
  if (route === 'entradas' && request.method === 'GET') return reply(await service.receipts(unit));
  const data = await readJson(request);
  if (productStatus?.[1]) {
    if (!isRecord(data) || !hasExactFields(data, ['revisao', 'status']) || !isStockId(data.revisao) || (data.status !== 'ATIVO' && data.status !== 'INATIVO')) invalid();
    return productReply(await service.setProductStatus(unit, productStatus[1], data.revisao, data.status));
  }
  if (productEdit?.[1] && request.method === 'DELETE') {
    if (!isRecord(data) || !hasExactFields(data, ['revisao']) || !isStockId(data.revisao)) invalid();
    return reply(await service.deleteProduct(unit, productEdit[1], data.revisao));
  }
  if (productLink?.[1]) {
    if (!isProductLinkInput(data)) invalid();
    return productReply(await service.linkProduct(unit, productLink[1], data));
  }
  if (route === 'produtos') {
    if (!isProdutoInput(data)) invalid();
    return productReply(await service.saveProduct(unit, data), 201);
  }
  if (productEdit?.[1]) {
    if (!isRecord(data) || !isStockId(data.revisao)) invalid();
    const { revisao, ...input } = data;
    if (!isProdutoInput(input)) invalid();
    return productReply(await service.saveProduct(unit, input, productEdit[1], revisao));
  }
  if (route === 'entradas') {
    if (!isEntradaInput(data)) invalid();
    return reply(await service.createReceipt(unit, data), 201);
  }
  if (confirmation?.[1] && confirmation[2] === 'confirmar') {
    if (!isRecord(data) || !hasExactFields(data, ['chave']) || typeof data.chave !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(data.chave)) invalid();
    return reply(await service.confirmReceipt(unit, confirmation[1], data.chave));
  }
  if (confirmation?.[1] && confirmation[2] === 'aprovar-divergencia') {
    if (!isRecord(data) || !hasExactFields(data, ['motivo']) || !isText(data.motivo, 500) || data.motivo.trim().length < 3) invalid();
    return reply(await service.approveReceipt(unit, confirmation[1], data.motivo.trim()));
  }
  throw new ApiError(404, 'NOT_FOUND', 'Rota não encontrada.');
}
