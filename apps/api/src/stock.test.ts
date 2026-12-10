import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EntradaInput, Product, ProdutoInput, Receipt, StockContext } from '@erp/contracts';
import { inventoryDifference, isInventoryCountInput, isInventoryOpeningInput } from '@erp/contracts';
import { createApp } from './index.ts';
import { ApiError } from './errors.ts';
import type { StockRepository } from './repositories/stock-repository.ts';

const input: ProdutoInput = {
  descricao: 'Arroz', complemento: '', unidade_medida_id: '1', categoria_id: '1', perecivel: false,
  armazenamento: 'SECO', fator_correcao: '1', apresentacao_compra: 'Saco', quantidade_apresentacao: '5',
  estoque_minimo: '0', estoque_maximo: null, ponto_reposicao: null, status: 'ATIVO',
};

test('RF-016 calcula falta, sobra e valor exato para comparação de inventário', () => {
  assert.deepEqual(inventoryDifference('20', '18', '4'), {
    quantidade: '-2.000000', valor: '-8.00', percentual: '10.00',
  });
  assert.deepEqual(inventoryDifference('40', '38', '2.75'), {
    quantidade: '-2.000000', valor: '-5.50', percentual: '5.00',
  });
  assert.deepEqual(inventoryDifference('0', '0.1', '0.05'), {
    quantidade: '0.100000', valor: '0.01', percentual: null,
  });
  assert.equal(inventoryDifference('20', '-5', '4'), undefined);
  assert.equal(inventoryDifference('20', '3.0000001', '4'), undefined);
});

test('RF-016 valida data de corte, escopo e intenção de contagem cega', () => {
  const base = { data_corte: '2026-12-04', contagem_cega: true };
  assert.ok(isInventoryOpeningInput({ ...base, escopo: { tipo: 'GERAL' } }));
  assert.ok(isInventoryOpeningInput({ ...base, escopo: { tipo: 'CATEGORIA', categoria_id: '9007199254740993' } }));
  assert.ok(isInventoryOpeningInput({ ...base, contagem_cega: false, escopo: { tipo: 'CAMARA', camara_id: '2' } }));
  assert.equal(isInventoryOpeningInput({ ...base, data_corte: '2026-02-30', escopo: { tipo: 'GERAL' } }), false);
  assert.equal(isInventoryOpeningInput({ ...base, escopo: { tipo: 'GERAL', camara_id: '2' } }), false);
  assert.equal(isInventoryOpeningInput({ ...base, unidade_id: '2', escopo: { tipo: 'GERAL' } }), false);
});

test('RF-016 preserva zero e seis decimais e rejeita saldo enviado pelo cliente', () => {
  const count = { revisao: '1', lote_id: '9007199254740993', camara_id: '2', quantidade: '0' };
  assert.ok(isInventoryCountInput(count));
  assert.ok(isInventoryCountInput({ ...count, quantidade: '0.000001' }));
  assert.equal(isInventoryCountInput({ ...count, quantidade: '0.0000001' }), false);
  assert.equal(isInventoryCountInput({ ...count, quantidade: '-1' }), false);
  assert.equal(isInventoryCountInput({ ...count, revisao: 1 }), false);
  assert.equal(isInventoryCountInput({ ...count, saldo_referencia: '20' }), false);
});
const product: Product = { ...input, id: '9007199254740993', revisao: '2', unidade_sigla: 'kg', categoria_descricao: 'Cereais', pode_excluir: true, motivo_exclusao: null };
const entry: EntradaInput = {
  data_entrada: '2026-11-09', fornecedor_id: '1', numero_nf: '000123', total_nota: '20', observacoes: '',
  itens: [{ produto_id: product.id, quantidade: '20', valor_unitario: '1', numero_lote: null, validade: null,
    camara_id: '1', temperatura: null, aspecto_embalagem: 'Íntegra', conformidade: 'CONFORME', motivo: '' }],
};
const receipt: Receipt = {
  ...entry, id: '9007199254740994', unidade_id: '1', fornecedor: 'Fornecedor sintético', total_itens: '20',
  estado: 'RASCUNHO', divergencia_aprovada: false,
  itens: [{ ...entry.itens[0]!, id: '3', produto: product.descricao, unidade_medida: 'kg', local: 'Depósito' }],
};
const context: StockContext = { medidas: [], categorias: [], fornecedores: [], locais: [], capacidades: {
  produto_escrever: true, produto_ciclo_vida: false, recebimento_escrever: true, divergencia_aprovar: false,
} };
const base = 'https://erp.test/api/unidades/1';
const key = '00000000-0000-4000-8000-000000000001';
const dishRecipe = {
  id: '91', versao_id: '92', descricao: 'Estrogonofe', tipo_prato: 'PROTEINA' as const, status: 'ATIVO' as const,
  numero: 1, rendimento_porcoes: 100, peso_porcao_g: null, unidade_porcao: null, porcoes_por_unidade_compra: null,
  modo_preparo: null, kcal_porcao: null, itens: [],
};
function request(path: string, method = 'GET', data?: unknown, headers: Record<string, string> = {}) {
  return new Request(base + path, {
    method, headers: { Authorization: 'Bearer sessao-estoque', ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
}
function fixture(options: { authError?: Error; repositoryError?: Error } = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const collect = (name: string, ...args: unknown[]) => {
    calls.push({ name, args });
    if (options.repositoryError) throw options.repositoryError;
  };
  const repository: StockRepository = {
    async stockPeriod(unit, input) {
      collect('stockPeriod', unit, input);
      return { mes: input.mes, estado: 'estado' in input ? input.estado : 'ABERTO',
        revisao: 'estado' in input ? '9' : null, fechar: true, reabrir: false };
    },
    async dishIngredients(unit, query) { collect('dishIngredients', unit, query); return { insumos: [] }; },
    async searchDishes(unit, query) { collect('searchDishes', unit, query); return { pratos: [], proximo: null }; },
    async createDishRecipe(unit, recipe) { collect('createDishRecipe', unit, recipe); return dishRecipe; },
    async versionDishRecipe(unit, id, version) {
      collect('versionDishRecipe', unit, id, version);
      return { ...dishRecipe, id, versao_id: '93', numero: 2 };
    },
    async dishRecipe(unit, id, version) { collect('dishRecipe', unit, id, version); return dishRecipe; },
    async menuDrafts(unit, cursor) { collect('menuDrafts', unit, cursor); return { rascunhos: [], proximo: null }; },
    async publishMenu(unit, version, input) { collect('publishMenu', unit, version, input); return { versao_id: version, revisao: '2' }; },
    async menuForecast(unit, version) { collect('menuForecast', unit, version); return { versao_id: version, margem_percentual: '5', insumos: [] }; },
    async menuForecastWithStock(unit, version, margins) {
      collect('menuForecastWithStock', unit, version, ...(margins ? [margins] : []));
      return { versao_id: version, margem_percentual: '5', insumos: [] };
    },
    async lotTrace(unit, lot) {
      collect('lotTrace', unit, lot);
      return { lote_id: lot, lote: 'L-1', produto: 'Arroz', medida: 'kg', fornecedor: 'Fornecedor', nota_fiscal: 'NF-1', refeicoes: [] };
    },
    async mealTrace(unit, meal) {
      collect('mealTrace', unit, meal);
      return { ...meal, lotes: [] };
    },
    async menuCategoryMargin(unit, category, input) {
      collect('menuCategoryMargin', unit, category, input);
      return { categoria_id: category, revisao: '2', margem_percentual: input?.margem_percentual ?? null, margem_padrao: '5' };
    },
    async menuForecastDetail(unit, version, product, measure) {
      collect('menuForecastDetail', unit, version, product, measure);
      return { versao_id: version, produto_id: product, medida_id: measure, linhas: [
        { data: '2026-11-25', tipo_refeicao: 'ALMOCO', ordem: 1, prato_versao_id: '6',
          prato: 'Estrogonofe', estimadas: 250, necessidade: '26.250000' },
      ] };
    },
    async publishedMenus(unit, cursor) { collect('publishedMenus', unit, cursor); return { publicados: [], proximo: null }; },
    async menuDraft(unit, version) {
      collect('menuDraft', unit, version);
      return { cardapio_id: '1', versao_id: version, inicio: '2026-11-26', fim: '2026-11-28', tipo_periodo: 'SEMANAL', revisao: '1', refeicoes: [] };
    },
    async menuMealDishes(unit, version, input) {
      collect('menuMealDishes', unit, version, input);
      return { revisao: '2', pratos: [] };
    },
    async editMenuEstimates(unit, version, changes) {
      collect('editMenuEstimates', unit, version, changes);
      return { cardapio_id: '1', versao_id: version, inicio: '2026-11-26', fim: '2026-11-28', tipo_periodo: 'SEMANAL',
        revisao: '2', refeicoes: changes.refeicoes };
    },
    async menuGrade(unit, period) { collect('menuGrade', unit, period); return { refeicoes: [{ data: period.inicio, tipo_refeicao: 'ALMOCO' }] }; },
    async createMenuDraft(unit, payload) { collect('createMenuDraft', unit, payload); return { cardapio_id: '1', versao_id: '2' }; },
    async lossReport(unit, query) {
      collect('lossReport', unit, query);
      return { inicio: query.inicio, periodicidade: query.periodicidade, unidade_id: unit,
        inicio_anterior: '2025-12-01', prejuizo_atual: '40', prejuizo_anterior: '0', itens: [] };
    },
    async registerLossBatch(unit, value) { collect('registerLossBatch', unit, value); return { ids: ['1', '2'] }; },
    async lossAttachment(unit, id) { collect('lossAttachment', unit, id); return { mime: 'image/png', base64: 'iVBORw0KGgo=' }; },
    async lossRegistrationContext(unit) { collect('lossRegistrationContext', unit); return { unidade_id: unit, data_referencia: '2026-11-25', motivos: [], posicoes: [] }; },
    async registerLoss(unit, value) { collect('registerLoss', unit, value); return { id: product.id }; },
    async pendingLosses(unit) { collect('pendingLosses', unit); return { unidade_id: unit, perdas: [] }; },
    async reviewLoss(unit, id, decision) { collect('reviewLoss', unit, id, decision); return { id, estado: decision }; },
    async context(unit) { collect('context', unit); return context; },
    async habitualSuppliers(unit, id, input) {
      collect('habitualSuppliers', unit, id, input);
      return { produto_id: id, revisao: '2', fornecedores: input?.fornecedores ?? [] };
    },
    async openInventory(unit, key, input) {
      collect('openInventory', unit, key, input);
      return { inventario_id: product.id };
    },
    async countInventory(unit, id, input) {
      collect('countInventory', unit, id, input);
      return { inventario_id: id, revisao: '2' };
    },
    async approveInventory(unit, id, revision) {
      collect('approveInventory', unit, id, revision);
      return { inventario_id: id, revisao: '2' };
    },
    async inventoryIndicator(unit, id, offset) {
      collect('inventoryIndicator', unit, id, offset);
      return { inventario_id: id, produtos: [], mais: false };
    },
    async readInventory(unit, id, offset) {
      collect('readInventory', unit, id, offset);
      return id === null ? { inventarios: [], mais: false } : {
        inventario_id: id, data_corte: '2026-12-08', escopo: 'GERAL', contagem_cega: true,
        revisao: '1', pode_contar: true, itens: [], mais: false,
      };
    },
    async products(unit, query) { collect('products', unit, query); return { produtos: [product], total: 1 }; },
    async availableProducts(unit, query) { collect('availableProducts', unit, query); return { produtos: [product], total: 1 }; },
    async linkProduct(unit, id, value) { collect('linkProduct', unit, id, value); return { produto: product }; },
    async saveProduct(unit, value, id, revision) { collect('saveProduct', unit, value, id, revision); return { produto: product }; },
    async setProductStatus(unit, id, revision, status) { collect('setProductStatus', unit, id, revision, status); return { produto: { ...product, status } }; },
    async deleteProduct(unit, id, revision) { collect('deleteProduct', unit, id, revision); return { excluida: true }; },
    async receipts(unit) { collect('receipts', unit); return { entradas: [receipt] }; },
    async createReceipt(unit, value) { collect('createReceipt', unit, value); return { entrada: receipt }; },
    async confirmReceipt(unit, id, confirmation) { collect('confirmReceipt', unit, id, confirmation); return { entrada: { ...receipt, estado: 'CONFIRMADA' } }; },
    async approveReceipt(unit, id, reason) { collect('approveReceipt', unit, id, reason); return { entrada: { ...receipt, divergencia_aprovada: true } }; },
    async balances(unit) { collect('balances', unit); return { saldos: [] }; },
    async alerts(unit) { collect('alerts', unit); return { unidade_id: unit, alertas: [] }; },
    async expiry(unit) {
      collect('expiry', unit);
      return { unidade_id: unit, data_referencia: '2026-11-23', lotes: [] };
    },
    async ledger(unit, query) {
      collect('ledger', unit, query);
      return { unidade_id: unit, produto_id: query.produto_id, lote_id: query.lote_id ?? null,
        unidade_medida: 'KG', saldo_corrente: '15', total: 0, itens: [] };
    },
  };
  return { calls, app: createApp(() => { throw Error('Estoque não deve usar sessão de configurações.'); }, (_env, token) => {
    assert.equal(token, 'sessao-estoque');
    return { repository, async authenticate() { if (options.authError) throw options.authError; } };
  }) };
}

test('RF-005 valida busca, gravação e número de versão da ficha', async () => {
  const { app, calls } = fixture();
  const path = '/pratos';
  const input = { descricao: 'Estrogonofe', tipo_prato: 'PROTEINA', rendimento_porcoes: 100, chave: key,
    itens: [{ produto_id: product.id, quantidade_receita: '10', custo_indireto: false }] };
  assert.equal((await app.fetch(new Request(base + path + '/insumos'))).status, 401);
  assert.equal((await app.fetch(request(path + '/insumos?q=a&q=b'))).status, 400);
  assert.equal((await app.fetch(request(path + '?q=a&q=b'))).status, 400);
  assert.equal((await app.fetch(request(path + '?tipo=INVALIDO'))).status, 400);
  assert.equal((await app.fetch(request(path + '/91?numero=0'))).status, 400);
  assert.equal((await app.fetch(request(path, 'POST', { ...input, status: 'ATIVO' }))).status, 422);
  assert.equal((await app.fetch(request(path + '/insumos?q=frango'))).status, 200);
  assert.equal((await app.fetch(request(path + '?q=frango&tipo=PROTEINA&antes=91'))).status, 200);
  assert.equal((await app.fetch(request(path, 'POST', input))).status, 201);
  assert.equal((await app.fetch(request(path + '/91?numero=1'))).status, 200);
  assert.deepEqual(calls, [
    { name: 'dishIngredients', args: ['1', 'frango'] },
    { name: 'searchDishes', args: ['1', { q: 'frango', tipo: 'PROTEINA', antes: '91' }] },
    { name: 'createDishRecipe', args: ['1', input] },
    { name: 'dishRecipe', args: ['1', '91', '1'] },
  ]);
});

test('RF-016 abre inventário pela API com chave de reenvio e sem aceitar dados de autoridade', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/inventarios';
  const opening = { data_corte: '2026-12-08', escopo: { tipo: 'GERAL' }, contagem_cega: true };
  assert.equal((await app.fetch(new Request(base + path, { method: 'POST' }))).status, 401);
  assert.equal((await app.fetch(request(path, 'POST', opening))).status, 422);
  assert.equal((await app.fetch(request(path, 'POST', { ...opening, chave: key, unidade_id: '2' }))).status, 422);
  const response = await app.fetch(request(path, 'POST', { ...opening, chave: key }));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { inventario_id: product.id });
  assert.deepEqual(calls, [{ name: 'openInventory', args: ['1', key, opening] }]);
});

test('RF-016 envia contagem exata e recebe somente o identificador e a revisão', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/inventarios/' + product.id + '/contagens';
  const count = { revisao: '1', lote_id: product.id, camara_id: '1', quantidade: '0' };
  assert.equal((await app.fetch(request(path, 'POST', { ...count, saldo_referencia: '20' }))).status, 422);
  assert.equal((await app.fetch(request(path, 'POST', { ...count, quantidade: 0 }))).status, 422);
  const response = await app.fetch(request(path, 'POST', count));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { inventario_id: product.id, revisao: '2' });
  const refresh = { revisao: '2', lote_id: product.id, camara_id: '1', acao: 'atualizar_referencia' };
  assert.equal((await app.fetch(request(path, 'PATCH', { ...refresh, quantidade: '0' }))).status, 422);
  assert.equal((await app.fetch(request(path, 'POST', refresh))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', refresh))).status, 200);
  assert.deepEqual(calls, [count, refresh].map(input => ({ name: 'countInventory', args: ['1', product.id, input] })));
});

test('RF-016 consulta inventários e posições com paginação validada', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/inventarios';
  assert.equal((await app.fetch(request(path + '?offset=0&offset=25'))).status, 422);
  assert.equal((await app.fetch(request(path + '/0'))).status, 400);
  assert.equal((await app.fetch(request(path + '?offset=25'))).status, 200);
  assert.equal((await app.fetch(request(path + '/' + product.id + '?offset=50'))).status, 200);
  assert.deepEqual(calls, [
    { name: 'readInventory', args: ['1', null, 25] },
    { name: 'readInventory', args: ['1', product.id, 50] },
  ]);
});

test('RF-016 exige a revisão do inventário para aprovar pela API', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/inventarios/' + product.id + '/aprovar';
  assert.equal((await app.fetch(request(path, 'POST', { revisao: 1 }))).status, 422);
  assert.equal((await app.fetch(request(path, 'POST', { revisao: '1', quantidade: '18' }))).status, 422);
  const response = await app.fetch(request(path, 'POST', { revisao: '1' }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { inventario_id: product.id, revisao: '2' });
  assert.deepEqual(calls, [{ name: 'approveInventory', args: ['1', product.id, '1'] }]);
});

test('RF-016 consulta divergência do inventário com paginação validada', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/inventarios/' + product.id + '/divergencias';
  assert.equal((await app.fetch(request(path + '?offset=-1'))).status, 422);
  const response = await app.fetch(request(path + '?offset=50'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { inventario_id: product.id, produtos: [], mais: false });
  assert.deepEqual(calls, [{ name: 'inventoryIndicator', args: ['1', product.id, 50] }]);
});

test('RF-005 cria versão seguinte sem aceitar alterações na identidade do prato', async () => {
  const { app, calls } = fixture();
  const path = '/pratos/91/versoes';
  const payload = { numero: '1', chave: key, rendimento_porcoes: 100,
    itens: [{ produto_id: product.id, quantidade_receita: '12', custo_indireto: false }] };
  assert.equal((await app.fetch(new Request(base + path, { method: 'POST' }))).status, 401);
  assert.equal((await app.fetch(request(path, 'GET'))).status, 405);
  assert.equal((await app.fetch(request(path, 'POST', { ...payload, numero: 1 }))).status, 422);
  assert.equal((await app.fetch(request(path, 'POST', { ...payload, descricao: 'Outro prato' }))).status, 422);
  const response = await app.fetch(request(path, 'POST', payload));
  assert.equal(response.status, 201);
  assert.equal((await response.json() as { numero: number }).numero, 2);
  assert.deepEqual(calls, [{ name: 'versionDishRecipe', args: ['1', '91', payload] }]);
});

test('RF-009 consulta página e detalhe de rascunhos com identificadores exatos', async () => {
  const { app, calls } = fixture();
  const path = '/cardapios/rascunhos';
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path + '?antes=1&antes=2'))).status, 400);
  assert.equal((await app.fetch(request(path + '/0'))).status, 400);
  assert.equal((await app.fetch(request(path + '?antes=' + product.id))).status, 200);
  const detail = await app.fetch(request(path + '/' + product.id));
  assert.equal(detail.status, 200);
  assert.equal((await detail.json() as { versao_id: string }).versao_id, product.id);
  assert.deepEqual(calls, [{ name: 'menuDrafts', args: ['1', product.id] }, { name: 'menuDraft', args: ['1', product.id] }]);
});

test('RF-009 exige revisão e aceita somente alterações de estimativas', async () => {
  const { app, calls } = fixture();
  const path = '/cardapios/rascunhos/' + product.id;
  const changes = { revisao: '1', refeicoes: [{ data: '2026-11-26', tipo_refeicao: 'ALMOCO', estimadas: 201 }] };
  assert.equal((await app.fetch(request(path, 'PATCH', { ...changes, estado: 'PUBLICADO' }))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...changes, revisao: 1 }))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...changes, substituir: false }))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', changes))).status, 200);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...changes, substituir: true }))).status, 200);
  assert.deepEqual(calls, [{ name: 'editMenuEstimates', args: ['1', product.id, changes] },
    { name: 'editMenuEstimates', args: ['1', product.id, { ...changes, substituir: true }] }]);
});

test('RF-009 publica somente com revisão e justificativa na unidade autenticada', async () => {
  const { app, calls } = fixture();
  const path = '/cardapios/rascunhos/' + product.id + '/publicar';
  const input = { revisao: '1', motivo: 'Planejamento revisado' };
  assert.equal((await app.fetch(new Request(base + path, { method: 'POST' }))).status, 401);
  assert.equal((await app.fetch(request(path, 'POST', { ...input, estado: 'PUBLICADO' }))).status, 422);
  const response = await app.fetch(request(path, 'POST', input));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { versao_id: product.id, revisao: '2' });
  assert.deepEqual(calls, [{ name: 'publishMenu', args: ['1', product.id, input] }]);
});

test('RF-010 consulta a previsão por versão publicada e unidade autenticada', async () => {
  const { app, calls } = fixture();
  const path = '/cardapios/publicados/' + product.id + '/previsao';
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path + '?margem=10'))).status, 400);
  assert.equal((await app.fetch(request(path + '?saldo=1&saldo=1'))).status, 400);
  assert.equal((await app.fetch(request(path + '?saldo=0'))).status, 400);
  assert.equal((await app.fetch(request(path + '?produto=2&medida=0'))).status, 400);
  assert.equal((await app.fetch(request(path, 'POST', {}))).status, 405);
  const response = await app.fetch(request(path));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { versao_id: product.id, margem_percentual: '5', insumos: [] });
  assert.equal((await app.fetch(request(path + '?saldo=1'))).status, 200);
  assert.equal((await app.fetch(request(path + '?saldo=1&margens=1'))).status, 200);
  assert.equal((await app.fetch(request(path + '?margens=1'))).status, 400);
  const detail = await app.fetch(request(path + '?produto=2&medida=3'));
  assert.equal(detail.status, 200);
  assert.deepEqual(await detail.json(), { versao_id: product.id, produto_id: '2', medida_id: '3', linhas: [
    { data: '2026-11-25', tipo_refeicao: 'ALMOCO', ordem: 1, prato_versao_id: '6',
      prato: 'Estrogonofe', estimadas: 250, necessidade: '26.250000' },
  ] });
  assert.deepEqual(calls, [{ name: 'menuForecast', args: ['1', product.id] }, { name: 'menuForecastWithStock', args: ['1', product.id] },
    { name: 'menuForecastWithStock', args: ['1', product.id, true] },
    { name: 'menuForecastDetail', args: ['1', product.id, '2', '3'] }]);
});

test('RF-010 lista cardápios publicados com o cursor validado', async () => {
  const { app, calls } = fixture();
  const path = '/cardapios/publicados';
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path + '?antes=1&antes=2'))).status, 400);
  const response = await app.fetch(request(path + '?antes=' + product.id));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { publicados: [], proximo: null });
  assert.deepEqual(calls, [{ name: 'publishedMenus', args: ['1', product.id] }]);
});

test('RF-024 consulta um lote da unidade com identificador exato', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/rastreabilidade';
  assert.equal((await app.fetch(new Request(base + path + '?lote=1'))).status, 401);
  assert.equal((await app.fetch(request(path + '?lote=1&lote=2'))).status, 400);
  const response = await app.fetch(request(path + '?lote=' + product.id));
  assert.equal(response.status, 200);
  assert.equal((await app.fetch(request(path + '?data=2026-02-30&tipo_refeicao=ALMOCO'))).status, 400);
  assert.equal((await app.fetch(request(path + '?data=2026-11-25&tipo_refeicao=ALMOCO'))).status, 200);
  assert.deepEqual(calls, [{ name: 'lotTrace', args: ['1', product.id] },
    { name: 'mealTrace', args: ['1', { data: '2026-11-25', tipo_refeicao: 'ALMOCO' }] }]);
});

test('RF-010 consulta e altera a margem da categoria com revisão e motivo', async () => {
  const { app, calls } = fixture();
  const path = '/cardapios/margens/' + product.id;
  const change = { revisao: '1', margem_percentual: '0', motivo: 'Margem da categoria' };
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...change, margem_percentual: '100.01' }))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...change, motivo: ' ' }))).status, 422);
  assert.equal((await app.fetch(request(path))).status, 200);
  assert.equal((await app.fetch(request(path, 'PATCH', change))).status, 200);
  assert.deepEqual(calls, [{ name: 'menuCategoryMargin', args: ['1', product.id, undefined] },
    { name: 'menuCategoryMargin', args: ['1', product.id, change] }]);
});

test('RN-027 encaminha somente a competência e os dados da transição autenticada', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/periodo';
  const mes = '2026-11-01';
  const change = { mes, estado: 'FECHADO', revisao: null, motivo: 'Competência conferida' };
  assert.equal((await app.fetch(new Request(base + path + '?mes=' + mes))).status, 401);
  assert.equal((await app.fetch(request(path + '?mes=2026-11-02'))).status, 400);
  assert.equal((await app.fetch(request(path + '?mes=' + mes + '&mes=' + mes))).status, 400);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...change, unidade_id: '2' }))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...change, estado: 'REABERTO' }))).status, 422);
  assert.equal((await app.fetch(request(path + '?mes=' + mes))).status, 200);
  assert.equal((await app.fetch(request(path, 'PATCH', change))).status, 200);
  assert.deepEqual(calls, [{name:'stockPeriod',args:['1',{mes}]},{name:'stockPeriod',args:['1',change]}]);
});

test('RF-009 consulta e edita pratos de uma refeição usando revisão e IDs exatos', async () => {
  const { app, calls } = fixture();
  const path = '/cardapios/rascunhos/' + product.id + '/pratos';
  const meal = { data: '2026-11-26', tipo_refeicao: 'ALMOCO' };
  const query = new URLSearchParams(meal);
  const add = { ...meal, acao: 'adicionar', revisao: '1', prato_versao_id: product.id };
  const remove = { ...meal, acao: 'remover', revisao: '2', ordem: 1 };
  assert.equal((await app.fetch(new Request(base + path + '?' + query))).status, 401);
  assert.equal((await app.fetch(request(path + '?' + query + '&data=2026-11-27'))).status, 400);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...add, prato_versao_id: 1 }))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...remove, prato_versao_id: product.id }))).status, 422);
  assert.equal((await app.fetch(request(path + '?' + query))).status, 200);
  assert.equal((await app.fetch(request(path, 'PATCH', add))).status, 200);
  assert.equal((await app.fetch(request(path, 'PATCH', remove))).status, 200);
  assert.deepEqual(calls, [meal, add, remove].map(value => ({ name: 'menuMealDishes', args: ['1', product.id, value] })));
});

test('RF-009 valida grade e rascunho sem aceitar campos de autoridade', async () => {
  const { app, calls } = fixture();
  const path = '/cardapios/rascunho';
  const period = { inicio: '2026-11-26', fim: '2026-11-28', tipo_periodo: 'SEMANAL' };
  const query = new URLSearchParams(period);
  const payload = { ...period, chave: key, refeicoes: [{ data: period.inicio, tipo_refeicao: 'ALMOCO', estimadas: 0 }] };
  assert.equal((await app.fetch(new Request(base + path + '?' + query))).status, 401);
  assert.equal((await app.fetch(request(path + '?' + query + '&inicio=2026-11-25'))).status, 400);
  assert.equal((await app.fetch(request(path, 'POST', { ...payload, estado: 'PUBLICADO' }))).status, 422);
  assert.equal((await app.fetch(request(path, 'POST', { ...payload, refeicoes: [...payload.refeicoes, ...payload.refeicoes] }))).status, 422);
  assert.equal((await app.fetch(request(path + '?' + query))).status, 200);
  const response = await app.fetch(request(path, 'POST', payload));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { cardapio_id: '1', versao_id: '2' });
  assert.deepEqual(calls, [{ name: 'menuGrade', args: ['1', period] }, { name: 'createMenuDraft', args: ['1', payload] }]);
});

test('RF-023 valida periodicidade, competência e parâmetros repetidos', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/relatorio-perdas';
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path + '?inicio=2026-02-01&periodicidade=anual'))).status, 400);
  assert.equal((await app.fetch(request(path + '?inicio=2026-01-01&periodicidade=mensal&inicio=2025-01-01'))).status, 400);
  assert.equal((await app.fetch(request(path + '?inicio=2026-01-01&periodicidade=mensal&motivo=a&motivo=b'))).status, 400);
  assert.equal((await app.fetch(request(path + '?inicio=2026-01-01&periodicidade=mensal&unidade=2'))).status, 400);
  assert.equal((await app.fetch(request(path + '?inicio=2026-01-01&periodicidade=mensal&escopo=todos'))).status, 400);
  const response = await app.fetch(request(path + '?inicio=2026-01-01&periodicidade=mensal&motivo=vencida&produto=arroz&escopo=consolidado'));
  assert.equal(response.status, 200);
  assert.deepEqual(calls, [{ name: 'lossReport', args: ['1', { inicio: '2026-01-01', periodicidade: 'mensal', motivo: 'vencida', produto: 'arroz', escopo: 'consolidado' }] }]);
});

test('RF-015 encaminha o lote de perdas e recusa lotes repetidos', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/perdas/lote';
  const row = { lote_id: '1', quantidade: '2' };
  const input = { camara_id: '1', data_registro: '2026-11-25', motivo_id: '1', justificativa: '', chave: key,
    itens: [row, { lote_id: product.id, quantidade: '5' }] };
  assert.equal((await app.fetch(request(path))).status, 405);
  assert.equal((await app.fetch(request(path, 'POST', { ...input, itens: [row, row] }))).status, 422);
  const response = await app.fetch(request(path, 'POST', input));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ids: ['1', '2'] });
  assert.deepEqual(calls, [{ name: 'registerLossBatch', args: ['1', input] }]);
});

test('RF-015 entrega foto somente com sessão e como download sem cache', async () => {
  const { app, calls } = fixture();
  const path = `/estoque/perdas/${product.id}/anexo`;
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path, 'POST'))).status, 405);
  const response = await app.fetch(request(path));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'image/png');
  assert.equal(response.headers.get('Content-Disposition'), `attachment; filename="perda-${product.id}.png"`);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from('iVBORw0KGgo=', 'base64'));
  assert.deepEqual(calls, [{ name: 'lossAttachment', args: ['1', product.id] }]);
});

test('RF-015 valida o registro por lote sem aceitar autoria ou estado do cliente', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/perdas/registro';
  const payload = { lote_id: product.id, camara_id: '1', data_registro: '2026-11-25', quantidade: '5', motivo_id: '1', justificativa: '', chave: key };
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path, 'POST', { ...payload, estado: 'APROVADA' }))).status, 422);
  assert.equal((await app.fetch(request(path, 'POST', { ...payload, quantidade: 5 }))).status, 422);
  assert.equal((await app.fetch(request(path))).status, 200);
  const response = await app.fetch(request(path, 'POST', payload));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: product.id });
  assert.deepEqual(calls, [
    { name: 'lossRegistrationContext', args: ['1'] },
    { name: 'registerLoss', args: ['1', payload] },
  ]);
});

test('RF-015 autentica a consulta e aceita somente uma decisão válida sobre a perda indicada', async () => {
  const { app, calls } = fixture();
  const path = '/estoque/perdas';
  const review = `${path}/${product.id}/revisao`;
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path + '?unidade=2'))).status, 400);
  assert.equal((await app.fetch(request(review))).status, 405);
  assert.equal((await app.fetch(request(review, 'POST', { estado: 'APROVADA', autor: '1' }))).status, 422);
  assert.equal((await app.fetch(request(review, 'POST', { estado: 'PENDENTE' }))).status, 422);
  assert.deepEqual(await (await app.fetch(request(path))).json(), { unidade_id: '1', perdas: [] });
  const response = await app.fetch(request(review, 'POST', { estado: 'REJEITADA' }));
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { id: product.id, estado: 'REJEITADA' });
  assert.deepEqual(calls, [
    { name: 'pendingLosses', args: ['1'] },
    { name: 'reviewLoss', args: ['1', product.id, 'REJEITADA'] },
  ]);
});

test('RF-017 autentica, encaminha filtros e rejeita query repetida ou exportação parcial solicitada', async () => {
  const { app, calls } = fixture();
  const path = `/estoque/extrato?produto_id=${product.id}`;
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path + '&produto_id=2'))).status, 400);
  assert.equal((await app.fetch(request(path + '&exportar=1&offset=50'))).status, 400);
  const response = await app.fetch(request(path + '&lote_id=7&tipo=REQUISICAO_RAPIDA&exportar=1'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal((await response.json() as { saldo_corrente: string }).saldo_corrente, '15');
  assert.deepEqual(calls, [{ name: 'ledger', args: ['1', {
    produto_id: product.id, lote_id: '7', tipo: 'REQUISICAO_RAPIDA', offset: 0, exportar: true,
  }] }]);
});

test('RF-027 exige sessão e consulta apenas a unidade selecionada, sem aceitar filtros', async () => {
  const { app, calls } = fixture();
  assert.equal((await app.fetch(new Request(base + '/estoque/vencimentos'))).status, 401);
  assert.equal((await app.fetch(request('/estoque/vencimentos?dias=40'))).status, 400);
  const response = await app.fetch(request('/estoque/vencimentos'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(calls, [{ name: 'expiry', args: ['1'] }]);
});

test('RF-029 exige sessão e preserva a unidade ao consultar alertas', async () => {
  const { app, calls } = fixture();
  assert.equal((await app.fetch(new Request(base + '/estoque/alertas'))).status, 401);
  assert.equal((await app.fetch(request('/estoque/alertas?perfil=GESTOR_UNIDADE'))).status, 400);
  const response = await app.fetch(request('/estoque/alertas'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(calls, [{ name: 'alerts', args: ['1'] }]);
});

test('estoque exige Bearer e não consulta dados sem identidade', async () => {
  const { app, calls } = fixture();
  const response = await app.fetch(new Request(base + '/estoque/contexto'));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('WWW-Authenticate'), 'Bearer');
  assert.equal(calls.length, 0);
});

test('catálogo disponível e vínculo preservam IDs/decimais e não aceitam campos globais',async()=>{
 const {app,calls}=fixture();
 const available=await app.fetch(request('/produtos/disponiveis?q=arroz&offset=50'));
 assert.equal(available.status,200);assert.deepEqual(calls[0],{name:'availableProducts',args:['1',{q:'arroz',offset:50}]});
 const body={revisao:'2',estoque_minimo:'0.000001',estoque_maximo:null,ponto_reposicao:null};
 const saved=await app.fetch(request(`/produtos/${product.id}/vinculo`,'POST',body));
 assert.equal(saved.status,200);assert.equal(saved.headers.get('ETag'),`"prod-${product.id}-2"`);assert.equal(saved.headers.get('Cache-Control'),'no-store, no-transform');
 assert.deepEqual(calls[1],{name:'linkProduct',args:['1',product.id,body]});
 for(const invalid of [{...body,descricao:'Não alterar'},{...body,estoque_minimo:0},{...body,estoque_maximo:'0'},{...body,ator_id:'x'},{...body,revisao:'0'}]){
  assert.equal((await app.fetch(request(`/produtos/${product.id}/vinculo`,'POST',invalid))).status,422);
 }
 assert.equal(calls.length,2);
 for(const query of ['?status=INATIVO','?q=a&q=b','?offset=-1','?unidade_id=2'])assert.equal((await app.fetch(request('/produtos/disponiveis'+query))).status,400);
 assert.equal((await app.fetch(request('/produtos/x/vinculo','POST',body))).status,400);
 assert.equal((await app.fetch(request(`/produtos/${product.id}/vinculo`))).status,405);
 assert.equal((await app.fetch(new Request(base+'/produtos/disponiveis'))).status,401);
});

test('vínculo mantém negações e conflito de revisão sem expor mensagens SQL',async()=>{
 const body={revisao:'2',estoque_minimo:'0',estoque_maximo:null,ponto_reposicao:null};
 for(const status of [403,404,409,412]){
  const {app}=fixture({repositoryError:new ApiError(status,'TEST','Mensagem segura')});
  const result=await app.fetch(request(`/produtos/${product.id}/vinculo`,'POST',body));assert.equal(result.status,status);
 }
});
test('contexto e listagens usam sessão própria e preservam IDs bigint textuais', async () => {
  const { app, calls } = fixture();
  for (const path of ['/estoque/contexto', '/estoque/saldos', '/produtos', '/entradas']) {
    const response = await app.fetch(request(path));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const result = await response.json();
    if (path === '/produtos') assert.equal(result.produtos[0].id, '9007199254740993');
  }
  assert.deepEqual(calls.map(call => call.name), ['context', 'balances', 'products', 'receipts']);
});
test('negação de autenticação impede consultas ao repository', async () => {
  const { app, calls } = fixture({ authError: new ApiError(401, 'UNAUTHORIZED', 'Sessão expirada.') });
  assert.equal((await app.fetch(request('/produtos'))).status, 401);
  assert.equal(calls.length, 0);
});
test('unidade e IDs inválidos são recusados sem consulta', async () => {
  const { app, calls } = fixture();
  assert.equal((await app.fetch(new Request('https://erp.test/api/unidades/0/estoque/contexto', { headers: { Authorization: 'Bearer sessao-estoque' } }))).status, 400);
  assert.equal((await app.fetch(request('/produtos/abc', 'PATCH', input))).status, 400);
  assert.equal((await app.fetch(request('/entradas/9223372036854775808/confirmar', 'POST', { chave: key }))).status, 400);
  assert.equal(calls.length, 0);
});
test('busca/paginação aceitam somente filtros previstos e não arredondam IDs', async () => {
  const { app, calls } = fixture();
  assert.equal((await app.fetch(request('/produtos?q=Arroz&status=INATIVO&offset=50'))).status, 200);
  assert.deepEqual(calls[0]?.args, ['1', { q: 'Arroz', status: 'INATIVO', offset: 50 }]);
  for (const suffix of ['?status=TODOS', '?offset=-1', '?offset=1e2', '?offset=2147483648', '?q=a&q=b', '?ator=1']) {
    assert.equal((await app.fetch(request('/produtos' + suffix))).status, 400);
  }
  assert.equal(calls.length, 1);
});
test('RF-003/RF-011 consulta e edita fornecedores habituais com revisão textual', async () => {
  const { app, calls } = fixture();
  const path = '/produtos/' + product.id + '/fornecedores-habituais';
  const input = { revisao: '1', fornecedores: ['13', '9007199254740999'] };
  assert.equal((await app.fetch(new Request(base + path))).status, 401);
  assert.equal((await app.fetch(request(path + '?unidade=2'))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...input, fornecedores: ['13', '13'] }))).status, 422);
  assert.equal((await app.fetch(request(path, 'PATCH', { ...input, revisao: 1 }))).status, 422);
  assert.equal((await app.fetch(request(path))).status, 200);
  const response = await app.fetch(request(path, 'PATCH', input));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { produto_id: product.id, revisao: '2', fornecedores: input.fornecedores });
  assert.deepEqual(calls, [{ name: 'habitualSuppliers', args: ['1', product.id, null] },
    { name: 'habitualSuppliers', args: ['1', product.id, input] }]);
});

test('produto criado retorna 201 e revisão ETag; edição encaminha revisão textual', async () => {
  const { app, calls } = fixture();
  const created = await app.fetch(request('/produtos', 'POST', input));
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('ETag'), '"prod-9007199254740993-2"');
  assert.equal(created.headers.get('Cache-Control'), 'no-store, no-transform');
  const updated = await app.fetch(request('/produtos/' + product.id, 'PATCH', { ...input, revisao: '1' }));
  assert.equal(updated.status, 200);
  assert.equal(updated.headers.get('Cache-Control'), 'no-store, no-transform');
  assert.deepEqual(calls[1]?.args, ['1', input, product.id, '1']);
});
test('produto recusa ator/saldo injetados, decimais numéricos, expoentes e máximo menor que mínimo', async () => {
  const { app, calls } = fixture();
  for (const value of [{ ...input, ator: '1' }, { ...input, saldo: '100' }, { ...input, fator_correcao: 1 }, { ...input, fator_correcao: '1e2' },
    { ...input, quantidade_apresentacao: '0' }, { ...input, estoque_minimo: '10', estoque_maximo: '9.999999' }, { ...input, categoria_id: 1 }]) {
    assert.equal((await app.fetch(request('/produtos', 'POST', value))).status, 422);
  }
  assert.equal((await app.fetch(request('/produtos/' + product.id, 'PATCH', input))).status, 422);
  assert.equal(calls.length, 0);
});
test('compra de 20 kg e confirmação idempotente preservam quantidade e chave', async () => {
  const { app, calls } = fixture();
  const created = await app.fetch(request('/entradas', 'POST', entry));
  assert.equal(created.status, 201);
  assert.deepEqual(calls[0]?.args, ['1', entry]);
  const confirmed = await app.fetch(request(`/entradas/${receipt.id}/confirmar`, 'POST', { chave: key }));
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json()).entrada.estado, 'CONFIRMADA');
  assert.deepEqual(calls[1]?.args, ['1', receipt.id, key]);
});
test('recebimento rejeita itens vazios, data inexistente, quantidades inválidas e ressalva sem motivo', async () => {
  const { app, calls } = fixture();
  for (const value of [{ ...entry, itens: [] }, { ...entry, data_entrada: '2026-02-30' }, { ...entry, itens: [{ ...entry.itens[0], quantidade: '-1' }] },
    { ...entry, itens: [{ ...entry.itens[0], quantidade: '0' }] }, { ...entry, itens: [{ ...entry.itens[0], conformidade: 'RESSALVA', motivo: '' }] },
    { ...entry, itens: [{ ...entry.itens[0], valor_unitario: '0.0000001' }] }, { ...entry, unidade_id: '2' }]) {
    assert.equal((await app.fetch(request('/entradas', 'POST', value))).status, 422);
  }
  assert.equal(calls.length, 0);
});
test('confirmação e aprovação rejeitam campos extras e preservam motivo', async () => {
  const { app, calls } = fixture();
  assert.equal((await app.fetch(request(`/entradas/${receipt.id}/confirmar`, 'POST', { chave: 'invalida' }))).status, 422);
  assert.equal((await app.fetch(request(`/entradas/${receipt.id}/confirmar`, 'POST', { chave: key, ator: '1' }))).status, 422);
  assert.equal((await app.fetch(request(`/entradas/${receipt.id}/aprovar-divergencia`, 'POST', { motivo: ' a ' }))).status, 422);
  assert.equal((await app.fetch(request(`/entradas/${receipt.id}/aprovar-divergencia`, 'POST', { motivo: ' Conferido pela gestão ' }))).status, 200);
  assert.deepEqual(calls[0]?.args, ['1', receipt.id, 'Conferido pela gestão']);
});
test('content-type, JSON inválido e limite de corpo não chegam ao serviço', async () => {
  const { app, calls } = fixture();
  assert.equal((await app.fetch(request('/produtos', 'POST', input, { 'Content-Type': 'text/plain' }))).status, 415);
  for (const [text, expected] of [['{', 400], [' '.repeat(65537), 413]] as const) {
    assert.equal((await app.fetch(new Request(base + '/produtos', { method: 'POST', headers: { Authorization: 'Bearer sessao-estoque', 'Content-Type': 'application/json' }, body: text }))).status, expected);
  }
  assert.equal(calls.length, 0);
});
test('métodos não suportados preservam Allow e HEAD sem corpo', async () => {
  const { app } = fixture();
  const response = await app.fetch(request('/produtos', 'DELETE'));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'GET, POST');
  const head = await app.fetch(request('/estoque/saldos', 'HEAD'));
  assert.equal(head.status, 405);
  assert.equal(await head.text(), '');
});
test('negação por unidade/permissão, conflito e revisão vencida mantêm status', async () => {
  for (const status of [403, 404, 409, 412, 422]) {
    const { app } = fixture({ repositoryError: new ApiError(status, 'STOCK_ERROR', 'Operação negada.') });
    const response = await app.fetch(request('/produtos', 'POST', input));
    assert.equal(response.status, status);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
});
test('erros inesperados do adaptador não expõem SQL ou detalhes internos', async () => {
  const { app } = fixture({ repositoryError: Error('segredo SQL interno') });
  const response = await app.fetch(request('/produtos'));
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /segredo|SQL|interno/);
});
test('produto ciclo HTTP exige revisão e payload estrito, autentica e separa métodos',async()=>{
 const {app,calls}=fixture();
 assert.equal((await app.fetch(request('/produtos/9007199254740993/status','POST',{revisao:'2',status:'INATIVO'}))).status,200);
 assert.equal((await app.fetch(request('/produtos/9007199254740993','DELETE',{revisao:'2'}))).status,200);
 assert.deepEqual(calls.map(c=>c.name),['setProductStatus','deleteProduct']);
 for(const data of [{revisao:2},{revisao:'2',ator_id:'qualquer'},{revisao:'0'},{}])assert.equal((await app.fetch(request('/produtos/1','DELETE',data))).status,422);
 assert.equal((await app.fetch(request('/produtos/1/status','POST',{revisao:'2',status:['INATIVO']}))).status,422);
 assert.equal((await app.fetch(new Request(base+'/produtos/1',{method:'DELETE',body:JSON.stringify({revisao:'2'})}))).status,401);
 assert.equal((await app.fetch(request('/produtos/1/status','GET'))).status,405);
});
