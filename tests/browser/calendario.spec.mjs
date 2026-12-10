import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const a='9007199254740993',b='9007199254740995';
const meal={tipo:'ALMOCO',inicio:'11:00',fim:'14:00',capacidade:null};
const config=(extra={})=>({unidade_id:a,revisao:'1',dias_semana:[1,2,3,4,5],atende_feriados:false,refeicoes:[{...meal}],excecoes:[],...extra});
async function setup(page,options={}){
 const state={calendar:options.calendar??null,writes:[],failure:0,queries:[]};
 const user={id:'10000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',email:'calendario@example.invalid'};
 await page.route('https://auth-ficticio.supabase.co/**',route=>route.fulfill({json:route.request().url().includes('/token')?{user,access_token:'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0ZSJ9.ficticio',refresh_token:'ficticio',expires_in:3600,token_type:'bearer'}:user}));
 await page.route('**/api/**',async route=>{const r=route.request(),u=new URL(r.url());if(u.pathname==='/api/auth/login')return route.fulfill({json:{access_token:'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0ZSJ9.ficticio',refresh_token:'ficticio'}});expect(r.headers().authorization).toMatch(/^Bearer /);
 if(u.pathname==='/api/me')return route.fulfill({json:{nome:'Pessoa sintética'}});
 if(u.pathname==='/api/unidades')return route.fulfill({json:{unidades:[{id:a,codigo:'TEST-A',nome:'Unidade sintética A'},{id:b,codigo:'TEST-B',nome:'Unidade sintética B'}]}});
 const unit=u.pathname.split('/')[3];if(u.pathname.includes('/calendario')){
  if(options.gate)await options.gate();
  if(u.pathname.endsWith('/funcionamento')){state.queries.push(u.search);return route.fulfill({json:{unidade:{id:unit},funcionamento:{data:u.searchParams.get('data'),revisao:state.calendar?.revisao??null,origem:'ESPECIAL',aberto:true,refeicoes:[{...meal,inicio:'18:00',fim:'20:00',capacidade:50}]}}});}
  if(r.method()==='PUT'){state.writes.push(r.postDataJSON());if(state.failure){const status=state.failure;state.failure=0;return route.fulfill({status,json:{error:{code:'TEST'}}});}const {motivo,revisao,...input}=r.postDataJSON();expect(motivo.length).toBeGreaterThan(2);state.calendar={...input,unidade_id:unit,revisao:String(BigInt(revisao??'0')+1n)};}
  return route.fulfill({json:{unidade:{id:unit,codigo:unit===a?'TEST-A':'TEST-B',nome:unit===a?'Unidade sintética A':'Unidade sintética B'},pode_editar:options.editable!==false,calendario:unit===a?state.calendar:null}});
 }
 if(u.pathname.endsWith('/produtos'))return route.fulfill({json:{produtos:[],total:0}});if(u.pathname.endsWith('/estoque/saldos'))return route.fulfill({json:{saldos:[]}});
 return route.fulfill({status:404,json:{error:{code:'TEST_UNKNOWN'}}});});
 await page.goto('/');await page.getByLabel('Nome de usuário',{exact:true}).fill('teste');await page.getByLabel('Senha',{exact:true}).fill('senha-ficticia');await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.getByLabel('Unidade de acesso',{exact:true}).selectOption(a);await page.getByRole('button',{name:'Acessar unidade',exact:true}).click();await page.getByRole('navigation',{name:'Principal'}).getByRole('link',{name:'Calendário e refeições',exact:true}).click();return state;
}
async function reviewSave(page,reason='Funcionamento sintético aprovado'){await page.getByRole('button',{name:'Revisar calendário',exact:true}).click();const d=page.getByRole('dialog');await d.getByLabel('Motivo da alteração *',{exact:true}).fill(reason);await d.getByRole('button',{name:'Salvar calendário',exact:true}).click();}
test('RF-010 exibe a previsão publicada e limpa a consulta ao mudar de unidade', async ({ page }) => {
  await setup(page);
  const version = '9007199254740999';
  const saved = { inicio: '2026-11-23', fim: '2026-11-29', tipo_periodo: 'SEMANAL', cardapio_id: '34', versao_id: version };
  let attempts = 0;
  let categoryMargin = null;
  await page.route('**/cardapios/margens/4', route => {
    if (route.request().method() === 'PATCH') {
      expect(route.request().postDataJSON()).toEqual({ revisao: '1', margem_percentual: '0', motivo: 'Ajuste de teste' });
      categoryMargin = '0';
    }
    return route.fulfill({ json: { categoria_id: '4', revisao: categoryMargin === null ? '1' : '2',
      margem_padrao: '8.25', margem_percentual: categoryMargin } });
  });
  await page.route(/\/cardapios\/publicados(?:\/|$)/, route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/publicados')) {
      const unit = url.pathname.split('/')[3];
      return route.fulfill({ json: { publicados: unit === a ? [saved] : [], proximo: null } });
    }
    expect(url.pathname).toBe(`/api/unidades/${a}/cardapios/publicados/${version}/previsao`);
    if (url.searchParams.has('produto')) {
      expect(url.search).toBe('?produto=2&medida=3');
      return route.fulfill({ json: { versao_id: version, produto_id: '2', medida_id: '3', linhas: [
        { data: '2026-11-25', tipo_refeicao: 'ALMOCO', ordem: 1, prato_versao_id: '6', prato: 'Estrogonofe',
          estimadas: 250, necessidade: '27.062500' },
      ] } });
    }
    expect(url.search).toBe('?saldo=1&margens=1');
    if (++attempts === 1) return route.fulfill({ status: 503, json: { error: { code: 'TEST' } } });
    return route.fulfill({ json: { versao_id: version, margem_percentual: '8.25',
      insumos: [{ produto_id: '2', produto: 'Peito de frango', medida_id: '3', medida: 'kg',
        necessidade: categoryMargin === '0' ? '25.000000' : '27.062500', categoria_id: '4',
        margem_aplicada: categoryMargin ?? '8.25', pode_editar_margem: true,
        embalagem_compra: { descricao: 'Bandeja de 750 g', quantidade: '0.750000' },
        primeiro_uso: '2026-11-25', vespera_primeiro_uso: '2026-11-24',
        categoria: '=Alimentos', saldo_atual: '25.000000', estoque_minimo: '10.000000' }] } });
  });
  await page.getByRole('link', { name: 'Cardápios', exact: true }).click();
  await page.getByRole('button', { name: 'Previsão de insumos' }).click();
  await page.getByRole('button', { name: 'Ver previsão do cardápio #34' }).click();
  await expect(page.getByRole('alert')).toContainText('Não foi possível concluir a consulta.');
  await page.getByRole('button', { name: 'Tentar novamente' }).click();
  await expect(page.getByText('Margem de 8,25%', { exact: false })).toBeVisible();
  const row = page.getByRole('row').filter({ hasText: 'Peito de frango' });
  await expect(row.getByRole('cell', { name: '27,0625', exact: true })).toBeVisible();
  await expect(row.getByRole('cell', { name: '25', exact: true })).toBeVisible();
  await expect(row.getByRole('cell', { name: 'Saldo atual insuficiente' })).toBeVisible();
  await page.evaluate(() => { window.print = () => document.body.setAttribute('data-print-requested', 'true'); });
  await page.getByRole('button', { name: 'Relatório da previsão' }).click();
  const report = page.getByRole('dialog', { name: 'Relatório de previsão de insumos' });
  await expect(report).toContainText('Unidade sintética A');
  await expect(report).toContainText('23/11/2026 a 29/11/2026');
  await expect(report).toContainText('Peito de frango');
  await report.getByRole('button', { name: 'Imprimir / salvar PDF' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-print-requested', 'true');
  const pdf = await page.pdf({ format: 'A4' });
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  await report.getByRole('button', { name: 'Fechar relatório' }).click();
  await page.getByRole('button', { name: 'Déficit para compras' }).click();
  const purchase = page.getByRole('dialog', { name: 'Relatório de déficit para compras' });
  await expect(purchase.getByRole('cell', { name: '2,0625', exact: true })).toBeVisible();
  await expect(purchase.getByRole('cell', { name: 'Bandeja de 750 g', exact: true })).toBeVisible();
  await expect(purchase.getByRole('cell', { name: '3', exact: true })).toBeVisible();
  await expect(purchase.getByRole('cell', { name: '2,25', exact: true })).toBeVisible();
  await expect(purchase.getByRole('cell', { name: '25/11/2026', exact: true })).toBeVisible();
  await expect(purchase.getByRole('cell', { name: '24/11/2026', exact: true })).toBeVisible();
  await purchase.getByRole('button', { name: 'Fechar relatório' }).click();
  const summaryDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar previsão em CSV' }).click();
  const summaryCsv = await readFile(await (await summaryDownload).path(), 'utf8');
  expect(summaryCsv).toContain('"Unidade sintética A";"34"');
  expect(summaryCsv).toContain('"Peito de frango";"\'=Alimentos";"kg";"27,062500";"25,000000"');
  await row.getByRole('button', { name: 'Detalhar Peito de frango em kg' }).click();
  const detail = page.getByRole('table', { name: 'Detalhe por dia e prato' });
  await expect(detail).toContainText('Estrogonofe');
  await expect(detail).toContainText('25/11/2026');
  await expect(detail).toContainText('27,0625');
  const detailDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar detalhe em CSV' }).click();
  const detailCsv = await readFile(await (await detailDownload).path(), 'utf8');
  expect(detailCsv).toContain('"2026-11-25";"Almoço";"Estrogonofe";"250";"27,062500"');
  await page.getByRole('button', { name: 'Relatório do detalhe' }).click();
  const detailReport = page.getByRole('dialog', { name: 'Relatório de necessidade por refeição e prato' });
  await expect(detailReport).toContainText('Estrogonofe');
  await expect(detailReport).toContainText('25/11/2026');
  await detailReport.getByRole('button', { name: 'Fechar relatório' }).click();
  await row.getByRole('button', { name: 'Ajustar margem' }).click();
  const marginDialog = page.getByRole('dialog');
  await marginDialog.getByLabel('Margem da categoria (%)').fill('0');
  await marginDialog.getByLabel('Motivo da alteração').fill('Ajuste de teste');
  await marginDialog.getByRole('button', { name: 'Salvar margem' }).click();
  await expect(row.getByRole('cell', { name: '0%', exact: true })).toBeVisible();
  await expect(row).toContainText('Saldo atual cobre a previsão');
  await page.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(b);
  await page.getByRole('button', { name: 'Previsão de insumos' }).click();
  await expect(page.getByText('Nenhum cardápio publicado nesta unidade.')).toBeVisible();
  await expect(row).toHaveCount(0);
});

test('RF-005 cadastra e versiona fichas com reenvio, histórico e proteção contra edição desatualizada', async ({ page }) => {
  await setup(page);
  const writes = [];
  const versions = [];
  const ingredient = '9007199254741003';
  const recipe = {
    id: '91', versao_id: '92', numero: 1, descricao: 'Estrogonofe', tipo_prato: 'PROTEINA', status: 'ATIVO',
    rendimento_porcoes: 100, peso_porcao_g: null, unidade_porcao: null, porcoes_por_unidade_compra: null, modo_preparo: null,
    kcal_porcao: null, itens: [{ produto_id: ingredient, produto: 'Peito de frango', unidade: 'KG', quantidade_receita: '10',
      quantidade_porcao: '0.1', fator_correcao: '1.25', custo_indireto: false, observacao: null }],
  };
  const searches = [];
  let latest = recipe;
  let ingredientUnit = 'KG';
  await page.route('**/pratos**', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'GET') {
      if (url.pathname.endsWith('/pratos')) {
        searches.push([...url.searchParams]);
        return route.fulfill({ json: { pratos: [{
          id: recipe.id, descricao: recipe.descricao, tipo_prato: recipe.tipo_prato, status: recipe.status,
          numero: latest.numero, rendimento_porcoes: latest.rendimento_porcoes,
        }], proximo: null } });
      }
      if (url.pathname.endsWith('/pratos/91')) {
        const numero = url.searchParams.get('numero');
        return route.fulfill({ json: numero === '1' ? recipe : latest });
      }
      expect(url.searchParams.get('q')).toBe('frango');
      return route.fulfill({ json: { insumos: [{ id: ingredient, descricao: 'Peito de frango', complemento: '',
        unidade: ingredientUnit, fator_correcao: '1.250000', custo_indireto: false }] } });
    }
    if (url.pathname.endsWith('/pratos/91/versoes')) {
      const input = req.postDataJSON();
      versions.push(input);
      if (versions.length === 1) return route.fulfill({ status: 503, json: {} });
      if (versions.length === 3) return route.fulfill({ status: 412, json: {} });
      latest = { ...recipe, versao_id: '93', numero: 2, itens: [
        { ...recipe.itens[0], quantidade_receita: '12', quantidade_porcao: '0.12' },
      ] };
      return route.fulfill({ status: 201, json: latest });
    }
    writes.push(req.postDataJSON());
    if (writes.length === 1) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ status: 201, json: recipe });
  });
  await page.getByRole('link', { name: 'Pratos e fichas', exact: true }).click();
  const createMode = page.getByRole('button', { name: 'Nova ficha técnica', exact: true });
  const savedMode = page.getByRole('button', { name: 'Consultar fichas salvas', exact: true });
  await expect(createMode).toHaveAttribute('aria-pressed', 'true');
  await expect(createMode).toHaveCSS('background-color', 'rgb(91, 15, 26)');
  await expect(savedMode).toHaveAttribute('aria-pressed', 'false');
  await savedMode.click();
  await expect(savedMode).toHaveAttribute('aria-pressed', 'true');
  await expect(createMode).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Buscar fichas' })).toBeVisible();
  await createMode.click();
  await expect(page.getByRole('heading', { name: 'Nova ficha técnica' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Buscar insumos' }).fill('frango');
  await page.getByRole('button', { name: 'Buscar insumos' }).click();
  await page.getByRole('button', { name: 'Adicionar Peito de frango' }).click();
  await page.getByRole('textbox', { name: 'Nome do prato' }).fill('Estrogonofe');
  await page.getByRole('combobox', { name: 'Tipo de prato' }).selectOption('PROTEINA');
  await page.getByRole('textbox', { name: 'Rendimento em porções' }).fill('100');
  await page.getByRole('textbox', { name: 'Quantidade da receita (KG)' }).fill('10,0');
  await page.getByRole('button', { name: 'Salvar ficha técnica' }).click();
  await page.getByRole('button', { name: 'Reenviar ficha' }).click();
  await expect(page.getByRole('status')).toContainText('Ficha técnica cadastrada. Versão 1.');
  await expect(page.getByRole('cell', { name: '0,1 KG', exact: true })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual(writes[1]);
  expect(writes[0].itens).toEqual([{ produto_id: ingredient, quantidade_receita: '10.0', custo_indireto: false }]);
  await page.getByRole('button', { name: 'Consultar fichas salvas' }).click();
  await page.getByRole('textbox', { name: 'Nome do prato ou ingrediente' }).fill('frango');
  await page.getByRole('combobox', { name: 'Tipo de prato', exact: true }).selectOption('PROTEINA');
  await page.getByRole('button', { name: 'Buscar fichas' }).click();
  await page.getByRole('button', { name: 'Abrir ficha de Estrogonofe' }).click();
  await expect(page.getByRole('region', { name: 'Insumos da ficha' })).toContainText('0,1 KG');
  expect(searches.at(-1)).toEqual([['q', 'frango'], ['tipo', 'PROTEINA']]);

  async function startVersion(quantity, initial) {
    await page.getByRole('button', { name: 'Criar nova versão' }).click();
    await page.getByRole('textbox', { name: 'Buscar insumos' }).fill('frango');
    await page.getByRole('button', { name: 'Buscar insumos' }).click();
    await page.getByRole('button', { name: 'Adicionar Peito de frango' }).click();
    const input = page.getByRole('textbox', { name: `Quantidade da receita (${ingredientUnit})` });
    await expect(input).toHaveValue(initial);
    await input.fill(quantity);
    await page.getByRole('button', { name: 'Salvar nova versão' }).click();
  }
  await startVersion('12', '10');
  await page.getByRole('button', { name: 'Reenviar ficha' }).click();
  await expect(page.getByRole('status')).toContainText('Versão 2.');
  expect(versions[0]).toEqual(versions[1]);
  expect(versions[0]).toMatchObject({ numero: '1', rendimento_porcoes: 100,
    itens: [{ produto_id: ingredient, quantidade_receita: '12', fator_correcao: '1.25' }] });
  expect(versions[0]).not.toHaveProperty('descricao');

  await page.getByRole('button', { name: 'Voltar à busca' }).click();
  await page.getByRole('button', { name: 'Abrir ficha de Estrogonofe' }).click();
  await page.getByRole('button', { name: 'Versão anterior' }).click();
  await expect(page.getByRole('region', { name: 'Insumos da ficha' })).toContainText('0,1 KG');
  await expect(page.getByRole('button', { name: 'Criar nova versão' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Voltar à versão mais recente da busca' }).click();
  ingredientUnit = 'G';
  await startVersion('14000', '');
  await expect(page.getByRole('alert')).toContainText('Uma versão mais recente foi salva.');
  await expect(page.getByRole('button', { name: 'Salvar nova versão' })).toBeDisabled();
  expect(versions[2].numero).toBe('2');
});

test('RF-009 mostra a grade da unidade e reusa o envio após resposta incerta', async ({ page }) => {
  await setup(page);
  const writes = [];
  await page.route('**/cardapios/rascunho**', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'POST') {
      writes.push(request.postDataJSON());
      return writes.length === 1 ? route.fulfill({ status: 503, json: {} })
        : route.fulfill({ status: 201, json: { cardapio_id: '34', versao_id: '56' } });
    }
    expect(url.searchParams.get('inicio')).toBe('2026-11-27');
    expect(url.searchParams.get('fim')).toBe('2026-11-28');
    const friday = { data: '2026-11-27', tipo_refeicao: 'ALMOCO' };
    const meals = url.pathname.includes(`/${a}/`) ? [friday]
      : [friday, { data: '2026-11-28', tipo_refeicao: 'JANTAR' }];
    return route.fulfill({ json: { refeicoes: meals } });
  });
  await page.getByRole('link', { name: 'Cardápios', exact: true }).click();
  const load = async () => {
    await page.getByLabel('Início', { exact: true }).fill('2026-11-27');
    await page.getByLabel('Fim', { exact: true }).fill('2026-11-28');
    await page.getByRole('button', { name: 'Consultar refeições' }).click();
  };
  await load();
  const lunch = page.getByRole('textbox', { name: 'Estimativa de Almoço em 27/11/2026' });
  await expect(lunch).toBeVisible();
  await expect(page.getByRole('textbox', { name: /Jantar/ })).toHaveCount(0);
  await lunch.fill('200');
  await page.getByRole('button', { name: 'Salvar rascunho' }).click();
  await expect(lunch).toBeDisabled();
  await page.getByRole('button', { name: 'Reenviar rascunho' }).click();
  await expect(page.getByRole('status')).toContainText('Rascunho #34 criado.');
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual(writes[1]);
  expect(writes[0].refeicoes).toEqual([{ data: '2026-11-27', tipo_refeicao: 'ALMOCO', estimadas: 200 }]);
  await page.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(b);
  await load();
  await expect(page.getByRole('textbox', { name: 'Estimativa de Jantar em 28/11/2026' })).toBeVisible();
});

test('RF-009 pagina rascunhos salvos e mostra as estimativas da versão selecionada', async ({ page }) => {
  await setup(page);
  const period = { inicio: '2026-11-27', fim: '2026-11-28', tipo_periodo: 'SEMANAL' };
  const saved = { ...period, cardapio_id: '34', versao_id: '9007199254740999' };
  let revision = '1';
  let count = 200;
  let replaced;
  let published = false;
  const changes = [];
  await page.route(/\/cardapios\/rascunho\?/, route => route.fulfill({ json: { refeicoes: [
    { data: period.inicio, tipo_refeicao: 'ALMOCO' }, { data: period.fim, tipo_refeicao: 'JANTAR' },
  ] } }));
  const rows = Array.from({ length: 25 }, (_, i) => ({
    ...period, cardapio_id: String(100 - i), versao_id: String(9007199254741030n - BigInt(i)),
  }));
  const cursor = rows.at(-1).versao_id;
  await page.route('**/cardapios/rascunhos**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.includes(`/${b}/`)) return route.fulfill({ json: { rascunhos: [], proximo: null } });
    if (url.pathname.endsWith('/publicar')) {
      expect(route.request().method()).toBe('POST');
      expect(route.request().postDataJSON()).toEqual({ revisao: '4', motivo: 'Planejamento revisado' });
      published = true;
      return route.fulfill({ json: { versao_id: saved.versao_id, revisao: '5' } });
    }
    if (url.pathname.endsWith('/' + saved.versao_id)) {
      if (route.request().method() === 'PATCH') {
        const edit = route.request().postDataJSON();
        changes.push(edit);
        if (revision === '1') {
          revision = '2';
          count = 205;
          return route.fulfill({ status: 412, json: {} });
        }
        expect(edit.revisao).toBe(revision);
        revision = String(Number(revision) + 1);
        count = edit.refeicoes[0].estimadas;
        if (edit.substituir) replaced = edit.refeicoes;
      }
      return route.fulfill({ json: { ...saved, revisao: revision,
        refeicoes: replaced ?? [{ data: period.inicio, tipo_refeicao: 'ALMOCO', estimadas: count }],
      } });
    }
    return route.fulfill({ json: url.searchParams.get('antes') === cursor
      ? { rascunhos: published ? [] : [saved], proximo: null } : { rascunhos: rows, proximo: cursor } });
  });
  await page.getByRole('link', { name: 'Cardápios', exact: true }).click();
  await page.getByRole('button', { name: 'Consultar rascunhos salvos' }).click();
  await page.getByRole('button', { name: 'Próxima página' }).click();
  await page.getByRole('button', { name: 'Abrir rascunho #34', exact: true }).click();
  const detail = page.getByRole('region', { name: 'Refeições do rascunho' });
  await expect(detail).toContainText('Almoço');
  await expect(detail).toContainText('200');
  await page.getByRole('button', { name: 'Editar estimativas' }).click();
  const estimate = page.getByRole('textbox', { name: 'Estimativa de Almoço em 27/11/2026' });
  await estimate.fill('210');
  await page.getByRole('button', { name: 'Salvar estimativas' }).click();
  await expect(page.getByRole('alert')).toContainText('Outra sessão alterou');
  await expect(estimate).toHaveValue('210');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Recarregar versão' }).click();
  await expect(detail).toContainText('205');
  await page.getByRole('button', { name: 'Editar estimativas' }).click();
  await estimate.fill('215');
  await page.getByRole('button', { name: 'Salvar estimativas' }).click();
  await expect(page.getByRole('status')).toContainText('Estimativas atualizadas.');
  await expect(detail).toContainText('215');
  expect(changes.map(change => [change.revisao, change.refeicoes[0].estimadas])).toEqual([['1', 210], ['2', 215]]);
  await page.getByRole('button', { name: 'Incluir ou remover refeições' }).click();
  await page.getByRole('checkbox', { name: 'Incluir Almoço em 27/11/2026' }).uncheck();
  await page.getByRole('button', { name: 'Salvar refeições' }).click();
  await expect(page.getByRole('alert')).toContainText('Mantenha pelo menos uma refeição');
  await page.getByRole('checkbox', { name: 'Incluir Jantar em 28/11/2026' }).check();
  await page.getByRole('textbox', { name: 'Estimativa de Jantar em 28/11/2026' }).fill('190');
  await page.getByRole('button', { name: 'Salvar refeições' }).click();
  await expect(page.getByRole('status')).toContainText('Refeições atualizadas.');
  await expect(detail).toContainText('190');
  await expect(detail.getByText('Almoço')).toHaveCount(0);
  expect(changes.at(-1)).toEqual({ revisao: '3', substituir: true, refeicoes: [
    { data: '2026-11-28', tipo_refeicao: 'JANTAR', estimadas: 190 },
  ] });
  await page.getByRole('button', { name: 'Publicar cardápio' }).click();
  await page.getByRole('textbox', { name: 'Justificativa da publicação' }).fill('Planejamento revisado');
  await page.getByRole('button', { name: 'Confirmar publicação' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Cardápio publicado.' })).toBeVisible();
  await expect(page.getByText('Nenhum rascunho nesta página.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Página anterior' })).toBeEnabled();
  await page.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(b);
  await page.getByRole('button', { name: 'Consultar rascunhos salvos' }).click();
  await expect(page.getByText('Nenhum rascunho nesta página.')).toBeVisible();
});

test('calendário não configurado usa modelo explícito e salva revisão/motivo após prévia',async({page})=>{
 const state=await setup(page);await expect(page.getByText('Calendário ainda não configurado.',{exact:false})).toBeVisible();await expect(page.getByRole('checkbox',{name:'Almoço',exact:true})).not.toBeChecked();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Usar modelo Adhemar Garcia',exact:true}).click();await expect(page.getByRole('checkbox',{name:'Segunda-feira',exact:true})).toBeChecked();await expect(page.getByRole('checkbox',{name:'Domingo',exact:true})).not.toBeChecked();await expect(page.getByLabel('Capacidade — Almoço',{exact:true})).toHaveValue('');
 await reviewSave(page);await expect(page.getByText('Calendário salvo com sucesso.',{exact:true})).toBeVisible();expect(state.writes).toHaveLength(1);expect(state.writes[0].revisao).toBeNull();expect(state.calendar.refeicoes[0].capacidade).toBeNull();await page.getByRole('button',{name:'Recarregar calendário',exact:true}).click();await expect(page.getByLabel('Início — Almoço',{exact:true})).toHaveValue('11:00');
});
test('calendário data especial substitui rotina e consulta passa pela API salva',async({page})=>{
 const state=await setup(page,{calendar:config()});await page.getByRole('button',{name:'Adicionar data especial',exact:true}).click();const e=page.getByRole('group',{name:'Edição da data especial',exact:true});await e.getByLabel('Data *',{exact:true}).fill('2026-11-15');await e.getByLabel('Descrição da data *',{exact:true}).fill('Domingo especial');await e.getByLabel('Funcionamento na data *',{exact:true}).selectOption('ESPECIAL');await e.getByRole('checkbox',{name:'Jantar',exact:true}).check();await e.getByLabel('Início — Jantar',{exact:true}).fill('18:00');await e.getByLabel('Fim — Jantar',{exact:true}).fill('20:00');await e.getByLabel('Capacidade — Jantar',{exact:true}).fill('50');await reviewSave(page);await expect(page.getByText('Calendário salvo com sucesso.',{exact:true})).toBeVisible();expect(state.writes[0].excecoes[0].refeicoes[0].capacidade).toBe(50);
 await page.getByLabel('Data da consulta',{exact:true}).fill('2026-11-15');await page.getByRole('button',{name:'Consultar funcionamento',exact:true}).click();await expect(page.getByText('Unidade com refeições nesta data.',{exact:true})).toBeVisible();expect(state.queries.at(-1)).toContain('data=2026-11-15');
});
test('RF-009 vincula e remove a versão da ficha na refeição do rascunho', async ({ page }) => {
  await setup(page);
  const target = { data: '2026-11-27', tipo_refeicao: 'ALMOCO' };
  const draft = { inicio: target.data, fim: target.data, tipo_periodo: 'SEMANAL', cardapio_id: '34', versao_id: '35' };
  const dish = { id: '91', numero: 2, descricao: 'Estrogonofe', tipo_prato: 'PROTEINA', status: 'ATIVO', rendimento_porcoes: 100 };
  let revision = '1';
  let dishes = [];
  await page.route(/\/api\/unidades\/\d+\/pratos(?:\?|\/91\?)/, route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/91')) {
      expect(url.searchParams.get('numero')).toBe('2');
      return route.fulfill({ json: { ...dish, versao_id: '93', peso_porcao_g: null, unidade_porcao: null,
        porcoes_por_unidade_compra: null, modo_preparo: null, kcal_porcao: null,
        itens: [{ produto_id: '42', produto: 'Frango', unidade: 'KG', quantidade_receita: '10',
          quantidade_porcao: '0.1', fator_correcao: '1', custo_indireto: false, observacao: null }] } });
    }
    expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'frango', tipo: 'PROTEINA' });
    return route.fulfill({ json: { pratos: [dish], proximo: null } });
  });
  await page.route('**/cardapios/rascunhos**', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/rascunhos')) return route.fulfill({ json: { rascunhos: [draft], proximo: null } });
    if (url.pathname.endsWith('/35')) return route.fulfill({ json: { ...draft, revisao: revision, refeicoes: [{ ...target, estimadas: 100 }] } });
    expect(url.pathname).toContain(`/${a}/cardapios/rascunhos/35/pratos`);
    if (request.method() === 'GET') {
      expect(Object.fromEntries(url.searchParams)).toEqual(target);
    } else {
      const body = request.postDataJSON();
      if (revision === '1') {
        revision = '2';
        return route.fulfill({ status: 412, json: {} });
      }
      if (revision === '2') {
        expect(body).toEqual({ ...target, revisao: '2', acao: 'adicionar', prato_versao_id: '93' });
        dishes = [{ ordem: 1, prato_versao_id: '93', prato_id: dish.id, numero: 2, descricao: dish.descricao }];
        revision = '3';
      } else {
        expect(body).toEqual({ ...target, revisao: '3', acao: 'remover', ordem: 1 });
        dishes = [];
        revision = '4';
      }
    }
    return route.fulfill({ json: { revisao: revision, pratos: dishes } });
  });
  await page.getByRole('link', { name: 'Cardápios', exact: true }).click();
  await page.getByRole('button', { name: 'Consultar rascunhos salvos' }).click();
  await page.getByRole('button', { name: 'Abrir rascunho #34' }).click();
  const manage = page.getByRole('button', { name: 'Pratos de Almoço em 27/11/2026' });
  await manage.click();
  await page.getByLabel('Nome ou ingrediente').fill('frango');
  await page.getByLabel('Tipo de prato').selectOption('PROTEINA');
  await page.getByRole('button', { name: 'Buscar pratos' }).click();
  const add = page.getByRole('button', { name: 'Adicionar Estrogonofe, versão 2' });
  await add.click();
  await expect(page.getByRole('alert')).toContainText('Outra sessão alterou o rascunho');
  await page.getByRole('button', { name: 'Recarregar pratos' }).click();
  await add.click();
  await expect(page.getByRole('list', { name: 'Pratos vinculados' })).toContainText('Estrogonofe · Versão 2');
  await page.getByRole('button', { name: 'Voltar às refeições' }).click();
  await manage.click();
  await page.getByRole('button', { name: 'Remover Estrogonofe, versão 2, posição 1' }).click();
  await expect(page.getByText('Nenhum prato vinculado.')).toBeVisible();
});

test('calendário conflito preserva rascunho/motivo e permite cancelar navegação',async({page})=>{
 const state=await setup(page,{calendar:config()});await page.getByLabel('Capacidade — Almoço',{exact:true}).fill('75');state.failure=412;await reviewSave(page,'Motivo preservado');await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Outra pessoa alterou');await expect(page.getByLabel('Motivo da alteração *',{exact:true})).toHaveValue('Motivo preservado');await page.getByRole('button',{name:'Voltar à edição',exact:true}).click();await expect(page.getByLabel('Capacidade — Almoço',{exact:true})).toHaveValue('75');page.once('dialog',d=>d.dismiss());await page.getByRole('navigation',{name:'Principal'}).getByRole('link',{name:'Produtos',exact:true}).click();await expect(page.getByRole('heading',{name:'Calendário e refeições',exact:true})).toBeVisible();expect(state.calendar.refeicoes[0].capacidade).toBeNull();
});
test('calendário leitor consulta/pagina/filtra/exporta datas salvas e muda de unidade sem mistura',async({page})=>{
 const dates=Array.from({length:13},(_,i)=>({data:`2027-01-${String(i+1).padStart(2,'0')}`,tipo:'FERIADO',descricao:i===0?'=Feriado especial':'Data '+i,refeicoes:[]}));await setup(page,{calendar:config({excecoes:dates}),editable:false});await expect(page.getByRole('button',{name:'Revisar calendário',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Adicionar data especial',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Próxima',exact:true}).click();await expect(page.getByText('13 datas · página 2',{exact:true})).toBeVisible();await page.getByLabel('Pesquisar datas',{exact:true}).fill('Feriado especial');await expect(page.getByText('1 datas · página 1',{exact:true})).toBeVisible();const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar datas salvas em CSV',exact:true}).click();const csv=await readFile(await(await pending).path(),'utf8');expect(csv).toContain('"\'=Feriado especial"');expect(csv).toContain('Unidade sintética A');expect(csv).not.toContain('Data 12');await page.getByRole('combobox',{name:'Unidade',exact:true}).selectOption(b);await expect(page.getByText('Calendário ainda não configurado.',{exact:false})).toBeVisible();await expect(page.getByText('=Feriado especial',{exact:true})).toHaveCount(0);
});
test('calendário rejeita datas incompletas sem enviar PUT e respeita 360/768/1280',async({page})=>{
 const state=await setup(page,{calendar:config()});await page.getByRole('button',{name:'Adicionar data especial',exact:true}).click();await page.getByRole('button',{name:'Revisar calendário',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Revise dias únicos');expect(state.writes).toHaveLength(0);for(const width of [360,768,1280]){await page.setViewportSize({width,height:900});expect(await page.locator('html').evaluate(el=>el.scrollWidth)).toBe(width);}
});
