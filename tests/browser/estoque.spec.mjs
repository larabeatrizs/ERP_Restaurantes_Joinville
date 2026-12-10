import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Transport doubles exercise UI state/DTOs. They do not prove hosted Auth, RLS or database atomicity.
const unit = '9007199254740993';
const otherUnit = '9007199254740995';
const productId = '9007199254741001';
const product = {
  id: productId, revisao: '9007199254741003', descricao: 'Arroz branco', complemento: '', unidade_medida_id: '11', categoria_id: '12',
  perecivel: true, armazenamento: 'SECO', fator_correcao: '1', apresentacao_compra: 'Pacote de 5 kg', quantidade_apresentacao: '5',
  estoque_minimo: '2.5', estoque_maximo: null, ponto_reposicao: null, status: 'ATIVO', unidade_sigla: 'kg', categoria_descricao: 'Grãos e secos',
  pode_excluir: true, motivo_exclusao: null,
};
const measureRow = {id:'51',revisao:'1',sigla:'G',descricao:'Grama teste',grandeza:'MASSA',fator_base:'0.001',status:'ATIVO',pode_excluir:true};
const categoryRow = {id:'12',revisao:'1',descricao:'Categoria teste',tipo_item:'ALIMENTO',armazenamento_padrao:'SECO',dias_alerta_validade:null,status:'ATIVO',pode_excluir:true};
const context = {
  medidas: [{ id: '11', sigla: 'kg', descricao: 'Quilograma' }],
  categorias: [{ id: '12', descricao: 'Grãos e secos', armazenamento_padrao: 'SECO' }],
  fornecedores: [{ id: '13', razao_social: 'Fornecedor de demonstração' }],
  locais: [{ id: '14', nome: 'Almoxarifado seco', tipo: 'SECO' }],
  capacidades: { produto_escrever: true, produto_ciclo_vida: false, recebimento_escrever: true, divergencia_aprovar: false },
};
function receipt(extra = {}) {
  return {
    id: '9007199254741021', unidade_id: unit, fornecedor_id: '13', fornecedor: 'Fornecedor de demonstração', numero_nf: 'NF-DEMO-20',
    data_entrada: '2026-11-09', total_nota: '80', total_itens: '80', observacoes: '', estado: 'RASCUNHO', divergencia_aprovada: false,
    itens: [{ id: '9007199254741023', produto_id: productId, produto: 'Arroz branco', unidade_medida: 'kg', quantidade: '20', valor_unitario: '4', numero_lote: 'ARROZ-20', validade: '2030-12-31', camara_id: '14', local: 'Almoxarifado seco', temperatura: null, aspecto_embalagem: 'Íntegra', conformidade: 'CONFORME', motivo: '' }], ...extra,
  };
}
async function setup(page, options = {}) {
  const state = { measures: options.measures ?? [{...measureRow}], measureFailure: 0, measureCsv: [], categories: options.categories ?? [{...categoryRow}], categoryFailure: 0, categoryCsv: [], products: options.products ?? [{ ...product }], available: [{ ...product }], receipts: options.receipts ?? [], balances: options.balances ?? [], writes: [], confirmKeys: [], confirmFailures: options.confirmFailures ?? [], productFailure: 0 };
  await page.route('https://auth-ficticio.supabase.co/**', route => {
    if (route.request().url().includes('/token')) return route.fulfill({ json: {
      access_token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0ZSJ9.ficticio', refresh_token: 'ficticio', token_type: 'bearer', expires_in: 3600,
      user: { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'teste@example.invalid' },
    } });
    if(route.request().url().endsWith('/user')) return route.fulfill({json:{id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',email:'teste@example.invalid'}});
    return route.fulfill({ json: {} });
  });
  await page.route('**/api/**', route => {
    const request = route.request(); const url = new URL(request.url());
    if(url.pathname==='/api/auth/login') return route.fulfill({json:{access_token:'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0ZSJ9.ficticio',refresh_token:'ficticio'}});
    expect(request.headers().authorization).toMatch(/^Bearer /);
    const respond = json => route.fulfill({ json });
    if (url.pathname === '/api/me') return respond({nome:'Pessoa de teste'});
    if (url.pathname === '/api/unidades') return respond({ unidades: [{ id: unit, codigo: 'DEMO-A', nome: 'Unidade de demonstração' }, { id: otherUnit, codigo: 'DEMO-B', nome: 'Outra unidade' }] });
    const activeUnit = url.pathname.split('/')[3];
    if (url.pathname.endsWith('/configuracoes')) return route.fulfill({ headers: { ETag: `"cfg-${activeUnit}-1"` }, json: { pode_editar: true, configuracao: { unidade_id: activeUnit, revisao: '1', modo_saida: 'POSTERIOR', margem_percentual: '5', dias_alerta_validade: 7, prazo_amostra_horas: 72, periodicidade_inventario_dias: 7, referencia_preco: 'MENOR_COTACAO', alerta_email_habilitado: false } } });
    if (url.pathname.endsWith('/estoque/contexto')) return respond({ ...context, capacidades: { ...context.capacidades, ...options.capabilities } });
    if (url.pathname.includes('/medidas')) {
      const caps=options.measureCaps??{editar:true,ciclo_vida:true};
      const filtered=state.measures.filter(c=>c.status===(url.searchParams.get('status')??'ATIVO')&&c.descricao.toLowerCase().includes((url.searchParams.get('q')??'').toLowerCase())).sort((a,b)=>a.descricao.localeCompare(b.descricao));
      if(url.searchParams.get('ordem')==='desc')filtered.reverse();
      if(url.pathname.endsWith('/exportar')){state.measureCsv.push(url.search);return route.fulfill({contentType:'text/csv; charset=utf-8',body:'"Descricao";"Fator-base"\r\n"Grama teste";"0,001"\r\n'});}
      if(request.method()==='GET'){const offset=Number(url.searchParams.get('offset')??0);return respond({medidas:filtered.slice(offset,offset+50),total:filtered.length,capacidades:caps});}
      const body=request.postDataJSON();state.writes.push({path:url.pathname,method:request.method(),body});
      if(state.measureFailure){const status=state.measureFailure;state.measureFailure=0;return route.fulfill({status,json:{error:{code:'TEST',message:'Outra pessoa alterou esta medida. Sua edicao foi preservada.'}}});}
      const id=url.pathname.split('/')[5];
      if(request.method()==='DELETE'){state.measures=state.measures.filter(c=>c.id!==id);return respond({excluida:true});}
      if(url.pathname.endsWith('/status')){const c=state.measures.find(c=>c.id===id);Object.assign(c,{status:body.status,revisao:String(BigInt(c.revisao)+1n)});return respond({medida:c});}
      const saved={...(state.measures.find(c=>c.id===id)??measureRow),...body,id:id??'33',revisao:id?String(BigInt(body.revisao)+1n):'1'};
      state.measures=state.measures.filter(c=>c.id!==saved.id);state.measures.push(saved);return respond({medida:saved});
    }
    if (url.pathname.includes('/categorias')) {
      const caps=options.categoryCaps??{editar:true,ciclo_vida:true};
      const filtered=state.categories.filter(c=>c.status===(url.searchParams.get('status')??'ATIVO')&&c.descricao.toLowerCase().includes((url.searchParams.get('q')??'').toLowerCase())).sort((a,b)=>a.descricao.localeCompare(b.descricao));
      if(url.searchParams.get('ordem')==='desc')filtered.reverse();
      if(url.pathname.endsWith('/exportar')){state.categoryCsv.push(url.search);return route.fulfill({contentType:'text/csv; charset=utf-8',body:'"Descricao";"Dias"\r\n"Categoria teste";"0"\r\n'});}
      if(request.method()==='GET'){const offset=Number(url.searchParams.get('offset')??0);return respond({categorias:filtered.slice(offset,offset+50),total:filtered.length,capacidades:caps});}
      const body=request.postDataJSON();state.writes.push({path:url.pathname,method:request.method(),body});
      if(state.categoryFailure){const status=state.categoryFailure;state.categoryFailure=0;return route.fulfill({status,json:{error:{code:'TEST',message:'Outra pessoa alterou esta categoria. Sua edicao foi preservada.'}}});}
      const id=url.pathname.split('/')[5];
      if(request.method()==='DELETE'){state.categories=state.categories.filter(c=>c.id!==id);return respond({excluida:true});}
      if(url.pathname.endsWith('/status')){const c=state.categories.find(c=>c.id===id);Object.assign(c,{status:body.status,revisao:String(BigInt(c.revisao)+1n)});return respond({categoria:c});}
      const saved={...(state.categories.find(c=>c.id===id)??categoryRow),...body,id:id??'33',revisao:id?String(BigInt(body.revisao)+1n):'1'};
      state.categories=state.categories.filter(c=>c.id!==saved.id);state.categories.push(saved);return respond({categoria:saved});
    }
    if (url.pathname.endsWith('/estoque/saldos')) return respond({ saldos: activeUnit === unit ? state.balances : [] });
    if (url.pathname.endsWith('/estoque/extrato') && options.ledger) return options.ledger(url, route);
    if (url.pathname.endsWith('/estoque/vencimentos') && options.expiry) return respond({
      unidade_id: activeUnit, data_referencia: '2026-11-23', lotes: activeUnit === unit ? options.expiry : [],
    });
    if (url.pathname.endsWith('/estoque/alertas') && options.alerts) return respond({
      unidade_id: activeUnit, alertas: activeUnit === unit ? options.alerts : [],
    });
    if (url.pathname.endsWith('/produtos/disponiveis')) {
      const filtered=state.available.filter(p=>p.descricao.toLowerCase().includes((url.searchParams.get('q')??'').toLowerCase()));
      const offset=Number(url.searchParams.get('offset')??0);return respond({produtos:filtered.slice(offset,offset+50),total:filtered.length});
    }
    if (url.pathname.endsWith('/vinculo')) {
      const body=request.postDataJSON();state.writes.push({path:url.pathname,method:request.method(),body});
      if(state.productFailure){const status=state.productFailure;state.productFailure=0;return route.fulfill({status,json:{error:{code:'TEST'}}});}
      const saved={...product,...body};state.products=[saved];state.available=[];return respond({produto:saved});
    }
    if (url.pathname.endsWith('/produtos') && request.method() === 'GET') {
      const filtered = state.products.filter(item => item.status === url.searchParams.get('status') && item.descricao.toLowerCase().includes((url.searchParams.get('q') ?? '').toLowerCase()));
      const offset = Number(url.searchParams.get('offset') ?? 0);
      return respond({ produtos: filtered.slice(offset, offset + 50), total: filtered.length });
    }
    if (url.pathname.includes('/produtos') && request.method() !== 'GET') {
      const body = request.postDataJSON(); state.writes.push({ path: url.pathname, method: request.method(), body });
      if (state.productFailure) { const status = state.productFailure; state.productFailure = 0; return route.fulfill({ status, json: { error: { code: 'TEST' } } }); }
      if(request.method()==='DELETE'){state.products=state.products.filter(p=>p.id!==url.pathname.split('/').at(-1));return respond({excluida:true});}
      if(url.pathname.endsWith('/status')){const saved={...state.products[0],status:body.status,revisao:String(BigInt(body.revisao)+1n)};state.products=[saved];return respond({produto:saved});}
      const saved = { ...body, id: productId, revisao: request.method() === 'PATCH' ? String(BigInt(body.revisao) + 1n) : '1', unidade_sigla: 'kg', categoria_descricao: 'Grãos e secos' };
      state.products = [saved]; return respond({ produto: saved });
    }
    if (url.pathname.endsWith('/entradas') && request.method() === 'GET') return respond({ entradas: activeUnit === unit ? state.receipts : [] });
    if (url.pathname.endsWith('/entradas') && request.method() === 'POST') {
      const body = request.postDataJSON(); state.writes.push({ path: url.pathname, method: request.method(), body });
      const saved = receipt({ ...body, itens: body.itens.map((item, index) => ({ ...item, id: String(40 + index), produto: 'Arroz branco', unidade_medida: 'kg', local: 'Almoxarifado seco' })) });
      state.receipts = [saved]; return respond({ entrada: saved });
    }
    if (url.pathname.endsWith('/confirmar')) {
      state.confirmKeys.push(request.postDataJSON().chave);
      if (state.confirmFailures.length) return route.fulfill({ status: state.confirmFailures.shift(), json: { error: { code: 'TEST' } } });
      const saved = { ...state.receipts[0], estado: 'CONFIRMADA' }; state.receipts = [saved];
      state.balances = [{ produto_id: productId, produto: 'Arroz branco', unidade_medida: 'kg', lote_id: '50', lote: 'ARROZ-20', validade: '2030-12-31', camara_id: '14', local: 'Almoxarifado seco', quantidade: '20', valor_unitario: '4' }];
      return respond({ entrada: saved });
    }
    if (url.pathname.endsWith('/aprovar-divergencia')) {
      state.writes.push({ path: url.pathname, method: request.method(), body: request.postDataJSON() });
      const saved = { ...state.receipts[0], divergencia_aprovada: true }; state.receipts = [saved]; return respond({ entrada: saved });
    }
    return route.fulfill({ status: 404, json: { error: { code: 'UNEXPECTED_TEST_ROUTE' } } });
  });
  await page.goto('/');
  await page.getByLabel('Nome de usuário', { exact: true }).fill('teste');
  await page.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByLabel('Unidade de acesso',{exact:true}).selectOption(unit);
  await page.getByRole('button',{name:'Acessar unidade',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Início',exact:true})).toBeVisible();
  return state;
}
async function navigate(page, name) { await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name, exact: true }).click(); }
test('RN-027 consulta, fecha e reabre a competência com revisão e motivo', async ({page}) => {
 const writes=[];
 let saved={estado:'ABERTO',revisao:null,fechar:true,reabrir:true};
 await setup(page);
 await page.route('**/estoque/periodo**', route => {
   const request=route.request();
   if(request.method()==='PATCH'){
     const input=request.postDataJSON();
     writes.push(input);
     saved={...saved,estado:input.estado,revisao:String(writes.length)};
     return route.fulfill({json:{mes:input.mes,...saved}});
   }
   return route.fulfill({json:{mes:new URL(request.url()).searchParams.get('mes'),...saved}});
 });
 await navigate(page,'Fechamento de estoque');
 await page.getByLabel('Competência').fill('2026-11');
 await expect(page.getByText('Aberto',{exact:true})).toBeVisible();
 await page.getByLabel('Motivo da alteração').fill('Fechamento de teste');
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Fechar mês',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Mês fechado.');
 await page.getByLabel('Motivo da alteração').fill('Reabertura de teste');
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Reabrir mês',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Mês reaberto.');
 expect(writes).toEqual([
   {mes:'2026-11-01',estado:'FECHADO',revisao:null,motivo:'Fechamento de teste'},
   {mes:'2026-11-01',estado:'REABERTO',revisao:'1',motivo:'Reabertura de teste'},
 ]);
});
test('produto ciclo confirma/cancela inativação na unidade e exclui elegível com revisão',async({page})=>{
 const state=await setup(page,{capabilities:{produto_ciclo_vida:true}});await navigate(page,'Produtos');
 page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Inativar Arroz branco',exact:true}).click();expect(state.writes).toHaveLength(0);
 page.once('dialog',d=>{expect(d.message()).toContain('nesta unidade');return d.accept();});await page.getByRole('button',{name:'Inativar Arroz branco',exact:true}).click();await expect(page.getByText('Nenhum produto encontrado para esta consulta.',{exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'Situação',exact:true}).selectOption('INATIVO');await expect(page.getByRole('button',{name:'Ativar Arroz branco',exact:true})).toBeVisible();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Excluir Arroz branco',exact:true}).click();await expect(page.getByText('Produto excluído com sucesso.',{exact:true})).toBeVisible();expect(state.writes.at(-1).body).toEqual({revisao:String(BigInt(product.revisao)+1n)});expect(state.writes.at(-1).method).toBe('DELETE');
});
test('produto ciclo explica bloqueios e I sem X não oferece inativação pela edição',async({page})=>{
 const state=await setup(page,{products:[{...product,pode_excluir:false,motivo_exclusao:'OUTRA_UNIDADE'}]});await navigate(page,'Produtos');await expect(page.getByRole('button',{name:'Excluir Arroz branco',exact:true})).toBeDisabled();await expect(page.getByText('Vinculado a outra unidade; use a inativação.',{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Inativar Arroz branco',exact:true})).toBeDisabled();
 await page.getByRole('button',{name:'Editar Arroz branco',exact:true}).click();await expect(page.getByRole('combobox',{name:'Situação',exact:true})).toBeDisabled();expect(state.writes).toHaveLength(0);
});
test('produto ciclo conflito não remove registro nem altera saldo e mantém interface responsiva',async({page})=>{
 const state=await setup(page,{capabilities:{produto_ciclo_vida:true}});await navigate(page,'Produtos');for(const width of [360,768,1280]){await page.setViewportSize({width,height:900});expect(await page.locator('html').evaluate(el=>el.scrollWidth)).toBe(width);}
 state.productFailure=409;page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Excluir Arroz branco',exact:true}).click();await expect(page.getByRole('alert')).toContainText('vínculos ou histórico');await expect(page.getByRole('button',{name:'Editar Arroz branco',exact:true})).toBeVisible();expect(state.products).toHaveLength(1);expect(state.balances).toEqual([]);
 state.productFailure=412;page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Inativar Arroz branco',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Outra pessoa alterou');expect(state.products[0].status).toBe('ATIVO');
});
test('relatório de produtos exporta todas as páginas do filtro e mantém precisão para leitor', async ({page}) => {
  const products=Array.from({length:51},(_,i)=>({...product,id:String(200+i),descricao:i===50?'=Arroz especial':'Arroz '+String(i).padStart(2,'0'),estoque_minimo:'900000000001.123456'}));
  const state=await setup(page,{products,capabilities:{produto_escrever:false}}); await navigate(page,'Produtos');
  await page.getByLabel('Buscar produto',{exact:true}).fill('Arroz'); await page.getByRole('button',{name:'Buscar',exact:true}).click();
  await expect(page.getByText('1 a 50 de 51 produtos',{exact:true})).toBeVisible();
  // An unsubmitted search must not silently change the applied filter.
  await page.getByLabel('Buscar produto',{exact:true}).fill('Não aplicado');
  await page.getByRole('button',{name:'Relatório de produtos',exact:true}).click();
  const dialog=page.getByRole('dialog'); await expect(dialog.getByText('51 linhas.',{exact:false})).toBeVisible();
  await expect(dialog.getByText('=Arroz especial',{exact:true})).toBeVisible();
  await expect(dialog.getByText('Unidade: Unidade de demonstração',{exact:true})).toBeVisible();
  const pending=page.waitForEvent('download'); await dialog.getByRole('button',{name:'Exportar relatório em CSV',exact:true}).click();
  const download=await pending; expect(download.suggestedFilename()).toBe('produtos.csv'); const csv=await readFile(await download.path(),'utf8');
  expect(csv.split('\r\n').filter(Boolean)).toHaveLength(52); expect(csv).toContain('900000000001,123456'); expect(csv).toContain('"\'=Arroz especial"'); expect(csv).toContain('Busca: Arroz'); expect(csv).not.toContain('Não aplicado');
  for(const width of [360,768,1280]){await page.setViewportSize({width,height:900}); expect(await page.locator('html').evaluate(el=>el.scrollWidth)).toBe(width); if(width===360){const table=dialog.getByLabel('Dados do relatório',{exact:true});expect(await table.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);}}
  await page.emulateMedia({media:'print'}); await expect(page.locator('#root')).toBeHidden(); await expect(dialog.getByRole('button',{name:'Fechar relatório'})).toBeHidden(); await expect(dialog.getByRole('heading')).toBeVisible();
  await page.emulateMedia({media:'screen'}); await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); expect(state.writes).toHaveLength(0);
});
test('relatório não oferece CSV parcial quando falha a segunda página ou ultrapassa o limite', async ({page}) => {
  await setup(page,{products:Array.from({length:51},(_,i)=>({...product,id:String(200+i),descricao:'Arroz '+i}))}); await navigate(page,'Produtos');
  await expect(page.getByText('1 a 50 de 51 produtos',{exact:true})).toBeVisible();
  let mode='failure'; await page.route('**/produtos?**',route=>{const offset=Number(new URL(route.request().url()).searchParams.get('offset')); if(mode==='limit')return route.fulfill({json:{produtos:[product],total:10001}}); if(offset===50)return route.fulfill({status:503,json:{error:{code:'TEST'}}}); return route.fallback();});
  await page.getByRole('button',{name:'Relatório de produtos',exact:true}).click(); await expect(page.getByRole('alert')).toContainText('Não foi possível'); await expect(page.getByRole('dialog')).toHaveCount(0);
  mode='limit'; await page.getByRole('button',{name:'Relatório de produtos',exact:true}).click(); await expect(page.getByRole('alert')).toContainText('10.000'); await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('relatório recusa paginação que mudou durante a geração e libera navegação após erro', async ({page}) => {
  await setup(page,{products:Array.from({length:51},(_,i)=>({...product,id:String(200+i),descricao:'Arroz '+i}))}); await navigate(page,'Produtos'); await expect(page.getByText('1 a 50 de 51 produtos',{exact:true})).toBeVisible();
  await page.route('**/produtos?**',route=>Number(new URL(route.request().url()).searchParams.get('offset'))===50?route.fulfill({json:{produtos:[{...product,id:'200'}],total:51}}):route.fallback());
  await page.getByRole('button',{name:'Relatório de produtos',exact:true}).click(); await expect(page.getByRole('alert')).toContainText('consulta mudou'); await expect(page.getByRole('dialog')).toHaveCount(0); await navigate(page,'Início'); await expect(page.getByRole('heading',{name:'Início',exact:true})).toBeVisible();
});
test('relatório de recebimentos identifica teto, rascunho e conformidade sem efetuar escrita', async ({page}) => {
  const state=await setup(page,{receipts:[receipt()],capabilities:{produto_escrever:false,recebimento_escrever:false}}); await navigate(page,'Recebimentos');
  await page.getByRole('button',{name:'Relatório de recebimentos',exact:true}).click(); const dialog=page.getByRole('dialog');
  await expect(dialog).toContainText('Até 50 registros mais recentes'); await expect(dialog).toContainText('não representa o histórico completo'); await expect(dialog.getByRole('cell',{name:'RASCUNHO',exact:true})).toBeVisible();
  const pending=page.waitForEvent('download'); await dialog.getByRole('button',{name:'Exportar relatório em CSV'}).click(); const csv=await readFile(await(await pending).path(),'utf8'); expect(csv).toContain('NF-DEMO-20');expect(csv).toContain('CONFORME');expect(csv).toContain('Unidade de demonstração');expect(state.writes).toHaveLength(0);
});
test('relatório de saldos respeita pesquisa e troca de unidade sem misturar posições', async ({page}) => {
  const balance={produto_id:productId,produto:'Arroz branco',unidade_medida:'kg',lote_id:'20',lote:'L-TESTE',validade:null,camara_id:'14',local:'Seco',quantidade:'7.000001',valor_unitario:'4.123456'};
  const state=await setup(page,{balances:[balance,{...balance,lote_id:'21',produto:'Feijão',lote:'OUTRO'}]}); await navigate(page,'Saldo');
  await page.getByLabel('Pesquisar saldos',{exact:true}).fill('arroz'); await page.getByRole('button',{name:'Relatório de saldos',exact:true}).click(); const dialog=page.getByRole('dialog');
  await expect(dialog).toContainText('1 posições'); await expect(dialog).not.toContainText('Feijão'); const pending=page.waitForEvent('download');await dialog.getByRole('button',{name:'Exportar relatório em CSV'}).click();const csv=await readFile(await(await pending).path(),'utf8');expect(csv).toContain('7,000001');expect(csv).not.toContain('Feijão');
  await page.keyboard.press('Escape');await page.getByRole('combobox',{name:'Unidade',exact:true}).selectOption(otherUnit);await expect(page.getByText('Nenhum saldo registrado nesta unidade.',{exact:true})).toBeVisible();await page.getByRole('button',{name:'Relatório de saldos',exact:true}).click();await expect(page.getByRole('dialog')).toContainText('Unidade: Outra unidade');await expect(page.getByRole('dialog')).not.toContainText('Arroz branco');expect(state.writes).toHaveLength(0);
});
test('RF-029 consulta alertas no Início e descarta a lista ao trocar de unidade', async ({ page }) => {
  await setup(page, { alerts: [
    { id: '20', produto: 'Feijão', tipo: 'LOTE_VENCIDO', lote: 'ABC', validade: '2026-11-22' },
    { id: productId, produto: 'Arroz branco', tipo: 'ESTOQUE_MINIMO', lote: null, validade: null },
  ] });
  await page.getByText('Alertas de estoque', { exact: true }).click();
  const panel = page.getByRole('region', { name: 'Alertas de estoque' });
  await expect(panel.getByRole('listitem').first()).toContainText('Lote vencido');
  await expect(panel.getByRole('listitem').last()).toContainText('Estoque no mínimo ou abaixo');
  await page.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(otherUnit);
  await page.getByText('Alertas de estoque', { exact: true }).click();
  await expect(panel).toContainText('Nenhum alerta de estoque para sua conta nesta unidade.');
});

test('RF-021 soma posições, destaca igualdade e informa falta de produto sem posição', async ({ page }) => {
  const balance = { produto_id: productId, produto: product.descricao, unidade_medida: 'kg', lote_id: '20',
    lote: 'L-1', validade: null, camara_id: '14', local: 'Seco', quantidade: '0.1', valor_unitario: '4' };
  await setup(page, { products: [{ ...product, estoque_minimo: '0.3' }, { ...product, id: '41', descricao: 'Feijão', estoque_minimo: '2' }],
    balances: [balance, { ...balance, lote_id: '21', quantidade: '0.2' }] });
  await navigate(page, 'Saldo');
  await page.getByRole('button', { name: 'Consultar estoque mínimo' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('columnheader', { name: 'Falta para o mínimo' })).toBeVisible();
  const rice = dialog.getByRole('row').filter({ hasText: 'Arroz branco' });
  await expect(rice).toHaveClass('error');
  await expect(rice.getByRole('cell').nth(3)).toHaveText('0,3');
  await expect(rice.getByRole('cell').nth(5)).toHaveText('0');
  const beans = dialog.getByRole('row').filter({ hasText: 'Feijão' });
  await expect(beans.getByRole('cell').nth(3)).toHaveText('0');
  await expect(beans.getByRole('cell').nth(5)).toHaveText('2');
});

test('RF-023 compara perdas aprovadas e permite exportar o relatório', async ({ page }) => {
  await setup(page);
  await page.route('**/estoque/relatorio-perdas?**', route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('inicio')).toBe('2026-11-01');
    expect(url.searchParams.get('periodicidade')).toBe('mensal');
    expect(url.searchParams.get('fornecedor')).toBe('Fornecedor A');
    expect(url.searchParams.get('motivo')).toBe('energia');
    return route.fulfill({ json: {
      unidade_id: unit, inicio: '2026-11-01', inicio_anterior: '2026-10-01', periodicidade: 'mensal',
      prejuizo_atual: '40.000000000000', prejuizo_anterior: '12.500000000000',
      itens: [{ motivo: 'Queda de energia', lote: 'L-1', produto: 'Arroz', categoria: 'Mercearia', prejuizo: '40.000000000000' }],
    } });
  });
  await navigate(page, 'Saldo');
  await expect(page.getByRole('checkbox', { name: 'Consolidar unidades vinculadas' })).toHaveCount(0);
  await page.getByLabel('Mês das perdas').fill('2026-11');
  await page.getByLabel('Fornecedor do lote').fill(' Fornecedor A ');
  await page.getByLabel('Motivo da perda').fill('energia');
  await page.getByRole('button', { name: 'Consultar perdas', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Competência 11/2026 · R$ 40,00');
  await expect(dialog).toContainText('Período anterior 10/2026 · R$ 12,50');
  await expect(dialog).toContainText('Fornecedor: Fornecedor A · Motivo: energia');
  await expect(dialog.getByRole('row', { name: /Queda de energia/ })).toContainText('R$ 40,00');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Exportar relatório em CSV' }).click();
  const csv = await download;
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);
  expect(await readFile(await csv.path(), 'utf8')).toContain('Fornecedor: Fornecedor A · Motivo: energia');
  await expect(dialog.getByRole('button', { name: 'Imprimir / salvar PDF' })).toBeVisible();
});

test('RF-023 identifica a unidade de cada lote no consolidado autorizado', async ({ page }) => {
  await setup(page, { capabilities: { perdas_consolidar: true } });
  await page.route('**/estoque/relatorio-perdas?**', route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get('escopo')).toBe('consolidado');
    return route.fulfill({ json: {
      unidade_id: unit, inicio: '2026-11-01', inicio_anterior: '2026-10-01', periodicidade: 'mensal',
      prejuizo_atual: '40', prejuizo_anterior: '0',
      unidades: [{ id: unit, nome: 'Bucarein' }, { id: otherUnit, nome: 'Adhemar Garcia' }],
      itens: [{ unidade_id: otherUnit, motivo: 'Avaria', lote: 'L-1', produto: 'Arroz', categoria: 'Mercearia', prejuizo: '40' }],
    } });
  });
  await navigate(page, 'Saldo');
  await page.getByLabel('Mês das perdas').fill('2026-11');
  await page.getByRole('checkbox', { name: 'Consolidar unidades vinculadas' }).check();
  await page.getByRole('button', { name: 'Consultar perdas', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Bucarein · Adhemar Garcia');
  await expect(dialog.getByRole('columnheader', { name: 'Unidade do lote' })).toBeVisible();
  await expect(dialog.getByRole('row', { name: /Avaria/ })).toContainText('Adhemar Garcia');
});

test('RF-027 apresenta validade, situação e valor em risco da unidade ativa', async ({ page }) => {
  const lot = { lote_id: '20', lote: 'L-VENCIDO', produto: product.descricao, validade: '2026-11-22',
    unidade_medida: 'kg', quantidade: '5', valor_unitario: '8', situacao: 'VENCIDO' };
  await setup(page, { expiry: [lot, { ...lot, lote_id: '21', lote: 'L-HOJE', validade: '2026-11-23', situacao: 'A_VENCER' }] });
  await navigate(page, 'Saldo');
  await page.getByRole('button', { name: 'Consultar vencimentos' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('columnheader', { name: 'Valor em risco (R$)' })).toBeVisible();
  await expect(dialog.getByRole('row').nth(1)).toContainText('L-VENCIDO');
  await expect(dialog.getByRole('row').nth(1)).toContainText('40,00');
  await expect(dialog.getByRole('row').nth(2)).toContainText('A vencer');
  await page.keyboard.press('Escape');
  await page.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(otherUnit);
  await page.getByRole('button', { name: 'Consultar vencimentos' }).click();
  await expect(dialog).toContainText('Nenhum lote vencido ou a vencer com saldo.');
  await expect(dialog).not.toContainText('L-VENCIDO');
});

test('RF-022 valoriza lotes por categoria, inclui inativos e recusa relatório incompleto', async ({ page }) => {
  const inactive = { ...product, id: '41', descricao: 'Feijão', status: 'INATIVO', categoria_id: '42', categoria_descricao: 'Leguminosas' };
  const balance = { produto_id: productId, produto: product.descricao, unidade_medida: 'kg', lote_id: '20',
    lote: 'L-1', validade: null, camara_id: '14', local: 'Seco', quantidade: '1', valor_unitario: '0.004' };
  const state = await setup(page, { products: [product, inactive], balances: [
    balance, { ...balance, lote_id: '21', lote: 'L-2' },
    { ...balance, produto_id: inactive.id, produto: inactive.descricao, lote_id: '22', lote: 'L-3', quantidade: '5', valor_unitario: '8' },
  ] });
  await navigate(page, 'Saldo');
  await page.getByLabel('Pesquisar saldos', { exact: true }).fill('arroz');
  const button = page.getByRole('button', { name: 'Consultar valor imobilizado' });
  await button.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('tr').filter({ hasText: 'Grãos e secos' })).toContainText('0,01');
  await expect(dialog.locator('tr').filter({ hasText: 'Leguminosas' })).toContainText('40,00');
  await expect(dialog.locator('tr').filter({ hasText: 'Total da unidade' })).toContainText('40,01');
  const pending = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Exportar relatório em CSV' }).click();
  expect(await readFile(await (await pending).path(), 'utf8')).toContain('"Total da unidade";"40,01"');
  await page.keyboard.press('Escape');
  state.products = [product];
  await button.click();
  await expect(page.getByRole('alert')).toContainText('O catálogo mudou');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(otherUnit);
  await button.click();
  await expect(dialog.locator('tr').filter({ hasText: 'Total da unidade' })).toContainText('0,00');
  await expect(dialog).not.toContainText('Leguminosas');
});

test('RF-017 exibe saldo após movimento e exporta apenas a seleção aplicada', async ({ page }) => {
  const balance = { produto_id: productId, produto: 'Arroz branco', unidade_medida: 'kg', lote_id: '20',
    lote: 'L-TESTE', validade: null, camara_id: '14', local: 'Seco', quantidade: '15', valor_unitario: '4' };
  let denyExport = true;
  const exportQueries = [];
  await setup(page, { balances: [balance], ledger(url, route) {
    const tipo = url.searchParams.get('tipo');
    if (url.searchParams.has('exportar')) {
      exportQueries.push(Object.fromEntries(url.searchParams));
      if (denyExport) return route.fulfill({ status: 403, json: { error: { code: 'ACCESS_DENIED' } } });
    }
    const row = { ocorrido_em: '2026-11-23T12:00:00.000000Z', lote_id: '20', lote: 'L-TESTE', local: '=Seco' };
    const items = [
      { ...row, id: '1', tipo: 'ENTRADA', quantidade: '20', saldo_apos: '20' },
      { ...row, id: '2', tipo: 'REQUISICAO_RAPIDA', quantidade: '-2', saldo_apos: '18' },
      { ...row, id: '3', tipo: 'REQUISICAO_RAPIDA', quantidade: '-3', saldo_apos: '15' },
    ].filter(item => !tipo || item.tipo === tipo);
    return route.fulfill({ json: { unidade_id: unit, produto_id: productId, lote_id: url.searchParams.get('lote_id'),
      unidade_medida: 'kg', saldo_corrente: '15', total: items.length, itens: items } });
  } });
  await navigate(page, 'Saldo');
  await page.getByRole('button', { name: 'Ver extrato de Arroz branco, lote L-TESTE' }).click();
  await expect(page.getByRole('columnheader', { name: 'Saldo após movimentação' })).toBeVisible();
  await expect(page.getByText('Saldo corrente: 15 kg')).toBeVisible();
  await page.getByLabel('Lote', { exact: true }).selectOption('20');
  await page.getByLabel('Tipo', { exact: true }).selectOption('REQUISICAO_RAPIDA');
  await page.getByRole('button', { name: 'Filtrar', exact: true }).click();
  await expect(page.getByRole('cell', { name: '18', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Entrada confirmada' })).toHaveCount(0);
  const downloads = [];
  page.on('download', download => downloads.push(download));
  await page.getByRole('button', { name: 'Exportar extrato em CSV' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(downloads).toHaveLength(0);
  denyExport = false;
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar extrato em CSV' }).click();
  const csv = await readFile(await (await pending).path(), 'utf8');
  expect(csv).toContain('"Saldo após movimentação"');
  expect(csv).toContain(`"'=Seco";"kg";"-2";"18"`);
  expect(csv).not.toContain('Entrada confirmada');
  expect(exportQueries).toEqual(Array(2).fill({ produto_id: productId, lote_id: '20', tipo: 'REQUISICAO_RAPIDA', offset: '0', exportar: '1' }));
});

test('RF-024 consulta origem e refeições vinculadas ao lote', async ({ page }) => {
  const balance = { produto_id: productId, produto: 'Arroz branco', unidade_medida: 'kg', lote_id: '20',
    lote: 'L-TESTE', validade: null, camara_id: '14', local: 'Seco', quantidade: '15', valor_unitario: '4' };
  await setup(page, { balances: [balance] });
  await page.route('**/estoque/rastreabilidade?*', route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.has('data')) {
      expect(Object.fromEntries(query)).toEqual({ data: '2026-11-25', tipo_refeicao: 'ALMOCO' });
      return route.fulfill({ json: { data: '2026-11-25', tipo_refeicao: 'ALMOCO', lotes: [
        { lote_id: '20', lote: 'L-TESTE', produto: 'Arroz branco', medida: 'kg', fornecedor: 'Fornecedor sintético',
          nota_fiscal: 'NF-123', refeicao_id: '9', cardapio_id: '5', quantidade: '5.000000' },
      ] } });
    }
    expect(query.get('lote')).toBe('20');
    return route.fulfill({ json: { lote_id: '20', lote: 'L-TESTE', produto: 'Arroz branco', medida: 'kg',
      fornecedor: 'Fornecedor sintético', nota_fiscal: 'NF-123', refeicoes: [
        { refeicao_id: '9', cardapio_id: '5', data: '2026-11-25', tipo_refeicao: 'ALMOCO', quantidade: '5.000000' },
      ] } });
  });
  await navigate(page, 'Saldo');
  await page.getByRole('button', { name: 'Rastrear lote L-TESTE' }).click();
  const report = page.getByRole('dialog', { name: 'Relatório de rastreabilidade do lote' });
  await expect(report).toContainText('Fornecedor sintético');
  await expect(report).toContainText('NF-123');
  await expect(report.getByRole('row').filter({ hasText: 'Almoço' })).toContainText('25/11/2026');
  await report.getByRole('button', { name: 'Fechar relatório' }).click();
  await page.getByLabel('Data da refeição').fill('2026-11-25');
  await page.getByRole('button', { name: 'Rastrear lotes da refeição' }).click();
  const inverse = page.getByRole('dialog', { name: 'Relatório de rastreabilidade da refeição' });
  await expect(inverse).toContainText('Almoço em 25/11/2026');
  await expect(inverse.getByRole('row').filter({ hasText: 'L-TESTE' })).toContainText('NF-123');
});

test('RF-003 edita fornecedores habituais preservando vínculo fora do catálogo ativo', async ({ page }) => {
  await setup(page);
  let revision = '1';
  const writes = [];
  await page.route('**/produtos/*/fornecedores-habituais', route => {
    if (route.request().method() === 'PATCH') {
      writes.push(route.request().postDataJSON());
      if (writes.length === 1) {
        revision = '2';
        return route.fulfill({ status: 412, json: {} });
      }
      return route.fulfill({ json: { produto_id: productId, revisao: '3', fornecedores: ['13', '99'] } });
    }
    return route.fulfill({ json: { produto_id: productId, revisao: revision, fornecedores: ['99'] } });
  });
  await navigate(page, 'Produtos');
  await page.getByRole('button', { name: 'Editar Arroz branco' }).click();
  await page.getByRole('button', { name: 'Fornecedores habituais', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Fornecedores habituais' });
  await expect(dialog.getByText('Fornecedor #99 indisponível no catálogo ativo')).toBeVisible();
  const add = async () => {
    await dialog.getByRole('combobox', { name: 'Fornecedor ativo' }).selectOption('13');
    await dialog.getByRole('button', { name: 'Adicionar fornecedor' }).click();
    await dialog.getByRole('button', { name: 'Salvar fornecedores' }).click();
  };
  await add();
  await expect(dialog.getByRole('alert')).toContainText('O produto foi alterado.');
  await expect(dialog.getByRole('button', { name: 'Salvar fornecedores' })).toBeDisabled();
  page.once('dialog', request => request.accept());
  await dialog.getByRole('button', { name: 'Atualizar consulta' }).click();
  await add();
  await expect(dialog.getByRole('status')).toContainText('Fornecedores habituais salvos.');
  expect(writes).toEqual([{ revisao: '1', fornecedores: ['99', '13'] }, { revisao: '2', fornecedores: ['99', '13'] }]);
});

test('RF-016 abre inventário por câmara e reenvia a mesma solicitação após falha', async ({ page }) => {
  await setup(page);
  const writes = [];
  await page.route('**/estoque/inventarios', route => {
    writes.push(route.request().postDataJSON());
    return writes.length === 1 ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ status: 201, json: { inventario_id: '9007199254740999' } });
  });
  await navigate(page, 'Saldo');
  await page.getByRole('button', { name: 'Abrir inventário' }).click();
  const dialog = page.getByRole('dialog', { name: 'Abrir inventário' });
  await dialog.getByLabel('Escopo').selectOption('CAMARA');
  const selection = dialog.getByRole('combobox', { name: 'Câmara', exact: true });
  await selection.selectOption({ index: 1 });
  const chamber = await selection.inputValue();
  await dialog.getByLabel('Contagem cega').check();
  await dialog.getByRole('button', { name: 'Confirmar abertura' }).click();
  await expect(dialog.getByLabel('Escopo')).toBeDisabled();
  await dialog.getByRole('button', { name: 'Reenviar abertura' }).click();
  await expect(page.getByRole('status')).toContainText('Inventário #9007199254740999 aberto.');
  expect(writes).toHaveLength(2);
  expect(writes[0]).toEqual(writes[1]);
  expect(writes[0]).toMatchObject({ data_corte: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    escopo: { tipo: 'CAMARA', camara_id: chamber }, contagem_cega: true });
});

test('RF-016 consulta inventário cego e registra uma contagem de zero', async ({ page }) => {
  await setup(page);
  const summary = { inventario_id: '91', data_corte: '2026-12-08', escopo: 'GERAL', contagem_cega: true };
  let count = null;
  let revision = '1';
  const item = { lote_id: '20', camara_id: '14', produto: 'Arroz branco', lote: 'L-TESTE', camara: 'Seco', medida: 'kg', referencia: null };
  await page.route('**/estoque/inventarios**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/contagens')) {
      if (request.method() === 'PATCH') {
        expect(request.postDataJSON()).toEqual({ revisao: '1', lote_id: '20', camara_id: '14', acao: 'atualizar_referencia' });
        revision = '2';
        return route.fulfill({ json: { inventario_id: '91', revisao: revision } });
      }
      expect(request.postDataJSON()).toEqual({ revisao: revision, lote_id: '20', camara_id: '14', quantidade: revision === '1' ? '18' : '0' });
      if (revision === '1') return route.fulfill({ status: 409, json: {} });
      count = '0.000000';
      revision = '3';
      return route.fulfill({ json: { inventario_id: '91', revisao: revision } });
    }
    if (path.endsWith('/91')) return route.fulfill({ json: { ...summary, revisao: revision,
      pode_contar: true, itens: [{ ...item, contagem: count }], mais: false } });
    return route.fulfill({ json: { inventarios: [summary], mais: false } });
  });
  await navigate(page, 'Saldo');
  await page.getByRole('button', { name: 'Consultar inventários' }).click();
  await page.getByRole('button', { name: 'Abrir inventário #91' }).click();
  const dialog = page.getByRole('dialog', { name: 'Inventário #91' });
  await expect(dialog.getByRole('cell', { name: 'Pendente' })).toBeVisible();
  await expect(dialog.getByRole('columnheader', { name: 'Referência' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Contar Arroz branco, lote L-TESTE, Seco' }).click();
  const quantity = dialog.getByLabel('Quantidade contada (kg)');
  await quantity.fill('18');
  await dialog.getByRole('button', { name: 'Salvar contagem' }).click();
  await dialog.getByRole('button', { name: 'Atualizar referência' }).click();
  await expect(quantity).toHaveValue('');
  await quantity.fill('0');
  await dialog.getByRole('button', { name: 'Salvar contagem' }).click();
  await expect(dialog.getByText('Contagem registrada.')).toBeVisible();
  await expect(dialog.getByRole('cell', { name: '0 kg' })).toBeVisible();
});

test('RF-016 gestor revisa divergência e confirma a aprovação', async ({ page }) => {
  await setup(page);
  const summary = { inventario_id: '91', data_corte: '2026-12-09', escopo: 'GERAL', contagem_cega: true };
  const item = { lote_id: '20', camara_id: '14', produto: 'Arroz', lote: 'L-TESTE', camara: 'Seco',
    medida: 'kg', referencia: '20.000000', contagem: '18.000000', valor_unitario_referencia: '4.000000' };
  const writes = [];
  await page.route('**/estoque/inventarios**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/divergencias')) return route.fulfill({ json: {
      inventario_id: '91', mais: false, produtos: [{ produto_id: '10', medida_id: '1', produto: 'Arroz', medida: 'kg',
        referencia: '20.000000', contagem: '18.000000', diferenca: '-2.000000', valor: '-8.00', percentual: '10.00' }],
    } });
    if (path.endsWith('/aprovar')) {
      writes.push(request.postDataJSON());
      return route.fulfill({ json: { inventario_id: '91', revisao: '3' } });
    }
    if (path.endsWith('/91')) return route.fulfill({ json: { ...summary, revisao: writes.length ? '3' : '2',
      encerrado: writes.length > 0, pode_aprovar: writes.length === 0, pode_contar: false,
      pendentes: 0, itens: [item], mais: false } });
    return route.fulfill({ json: { inventarios: [summary], mais: false } });
  });
  await navigate(page, 'Saldo');
  await page.getByRole('button', { name: 'Consultar inventários' }).click();
  await page.getByRole('button', { name: 'Abrir inventário #91' }).click();
  const dialog = page.getByRole('dialog', { name: 'Inventário #91' });
  await expect(dialog.getByRole('cell', { name: '-2 kg', exact: true })).toBeVisible();
  await expect(dialog.getByRole('cell', { name: 'R$ -8,00', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Aprovar inventário' }).click();
  expect(writes).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Confirmar aprovação' }).click();
  await expect(dialog.getByText('Inventário aprovado e encerrado.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Aprovar inventário' })).toHaveCount(0);
  expect(writes).toEqual([{ revisao: '2' }]);
  await dialog.getByRole('button', { name: 'Relatório de divergências' }).click();
  const report = page.getByRole('dialog', { name: 'Divergências do inventário #91' });
  await expect(report.getByRole('cell', { name: '10%', exact: true })).toBeVisible();
  await report.getByRole('button', { name: 'Voltar ao inventário' }).click();
  await expect(dialog.getByText(/Encerrado/).first()).toBeVisible();
});

test('RF-016 simula divergência por lote e local usando a contagem digitada', async ({ page }) => {
  await setup(page, { balances: [{ produto_id: productId, produto: 'Arroz branco', unidade_medida: 'kg',
    lote_id: '20', lote: 'L-TESTE', validade: null, camara_id: '14', local: 'Seco', quantidade: '20', valor_unitario: '4' }] });
  await navigate(page, 'Saldo');
  await page.getByRole('button', { name: 'Simular contagem' }).click();
  const dialog = page.getByRole('dialog', { name: 'Simular divergência de inventário' });
  await dialog.getByLabel('Quantidade contada em kg').fill('18');
  await expect(dialog.getByText('-2 kg', { exact: true })).toBeVisible();
  await expect(dialog.getByText('R$ -8,00', { exact: true })).toBeVisible();
  await expect(dialog.getByText('10%', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Fechar simulação' }).click();
  await expect(page.getByRole('cell', { name: '20 kg', exact: true })).toBeVisible();
});

test('medidas cadastra fator exato em português e reabre null sem alterar precisão',async({page})=>{
 const state=await setup(page);await navigate(page,'Unidades de medida');await page.getByRole('button',{name:'Incluir medida',exact:true}).click();await page.getByLabel('Descrição *',{exact:true}).fill('Miligrama teste');await page.getByLabel('Sigla *',{exact:true}).fill('MG');await page.getByLabel('Fator-base',{exact:true}).fill('0,000001');await page.getByRole('button',{name:'Salvar medida',exact:true}).click();await expect(page.getByText('Medida salva com sucesso.',{exact:true})).toBeVisible();expect(state.writes.at(-1).body.fator_base).toBe('0.000001');expect(state.writes.at(-1).body).not.toHaveProperty('status');
 await page.getByRole('button',{name:'Editar Miligrama teste',exact:true}).click();await page.getByLabel('Fator-base',{exact:true}).fill('');await page.getByRole('button',{name:'Salvar medida',exact:true}).click();await page.getByRole('button',{name:'Visualizar Miligrama teste',exact:true}).click();await expect(page.getByLabel('Fator-base',{exact:true})).toHaveValue('');await expect(page.getByLabel('Sigla *',{exact:true})).toBeDisabled();expect(state.writes.at(-1).body.fator_base).toBeNull();
});
test('medidas valida zero/precisão e preserva rascunho após 412 e navegação cancelada',async({page})=>{
 const state=await setup(page);await navigate(page,'Unidades de medida');await page.getByRole('button',{name:'Editar Grama teste',exact:true}).click();await page.getByLabel('Fator-base',{exact:true}).fill('0');await page.getByRole('button',{name:'Salvar medida',exact:true}).click();await expect(page.getByLabel('Fator-base',{exact:true})).toHaveAttribute('aria-invalid','true');expect(state.writes).toHaveLength(0);
 await page.getByLabel('Fator-base',{exact:true}).fill('0,123456');state.measureFailure=412;await page.getByRole('button',{name:'Salvar medida',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Outra pessoa');await expect(page.getByLabel('Fator-base',{exact:true})).toHaveValue('0,123456');page.once('dialog',d=>d.dismiss());await page.getByRole('navigation',{name:'Principal'}).getByRole('link',{name:'Produtos',exact:true}).click();await expect(page.getByLabel('Fator-base',{exact:true})).toHaveValue('0,123456');
});
test('medidas ciclo de vida confirma e consulta não recebe poderes de edição/X',async({page})=>{
 const state=await setup(page);await navigate(page,'Unidades de medida');page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Inativar Grama teste',exact:true}).click();expect(state.writes).toHaveLength(0);page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Inativar Grama teste',exact:true}).click();await expect(page.getByText('Nenhuma medida encontrada.',{exact:true})).toBeVisible();await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('INATIVO');await expect(page.getByRole('button',{name:'Ativar Grama teste',exact:true})).toBeVisible();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Excluir Grama teste',exact:true}).click();await expect(page.getByText('Nenhuma medida encontrada.',{exact:true})).toBeVisible();
});
test('medidas pagina/exporta filtros e cabe em 360/768/1280 com vínculos protegidos',async({page})=>{
 const measures=Array.from({length:51},(_,i)=>({...measureRow,id:String(100+i),descricao:'Medida '+String(i).padStart(2,'0'),pode_excluir:false}));const state=await setup(page,{measures,measureCaps:{editar:false,ciclo_vida:false}});await navigate(page,'Unidades de medida');await expect(page.getByRole('button',{name:'Incluir medida',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Excluir Medida 00',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Editar Medida 00',exact:true})).toBeDisabled();
 for(const width of [360,768,1280]){await page.setViewportSize({width,height:900});expect(await page.locator('html').evaluate(el=>el.scrollWidth)).toBe(width);}
 await page.getByRole('button',{name:'Próxima',exact:true}).click();await expect(page.getByRole('button',{name:'Visualizar Medida 50',exact:true})).toBeVisible();await page.getByRole('combobox',{name:'Ordenação',exact:true}).selectOption('desc');await page.getByLabel('Buscar medida',{exact:true}).fill('Medida 50');await page.getByRole('button',{name:'Buscar',exact:true}).click();await expect(page.getByText('1 medidas · página 1',{exact:true})).toBeVisible();const download=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar CSV',exact:true}).click();expect((await download).suggestedFilename()).toBe('medidas.csv');expect(state.measureCsv.at(-1)).toContain('offset=0');expect(state.measureCsv.at(-1)).toContain('q=Medida+50');expect(state.writes).toHaveLength(0);
});
test('categorias cadastra zero, edita null e reabre consulta sem escrita implícita', async ({page}) => {
 const state=await setup(page);await navigate(page,'Categorias');await page.getByRole('button',{name:'Incluir categoria',exact:true}).click();
 await page.getByLabel('Descrição *',{exact:true}).fill('Categoria nova');await page.getByLabel('Dias de alerta de validade',{exact:true}).fill('0');await page.getByRole('button',{name:'Salvar categoria',exact:true}).click();
 await expect(page.getByText('Categoria salva com sucesso.',{exact:true})).toBeVisible();expect(state.writes.at(-1).body.dias_alerta_validade).toBe(0);expect(state.writes.at(-1).body).not.toHaveProperty('status');
 await page.getByRole('button',{name:'Editar Categoria nova',exact:true}).click();await page.getByLabel('Dias de alerta de validade',{exact:true}).fill('');await page.getByRole('button',{name:'Salvar categoria',exact:true}).click();
 await page.getByRole('button',{name:'Visualizar Categoria nova',exact:true}).click();await expect(page.getByLabel('Descrição *',{exact:true})).toBeDisabled();await expect(page.getByLabel('Dias de alerta de validade',{exact:true})).toHaveValue('');expect(state.writes.at(-1).body.dias_alerta_validade).toBeNull();
});
test('categorias ciclo de vida confirma e exclusão com vínculos é explicada', async ({page}) => {
 const state=await setup(page);await navigate(page,'Categorias');page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Inativar Categoria teste',exact:true}).click();expect(state.writes).toHaveLength(0);
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Inativar Categoria teste',exact:true}).click();await expect(page.getByText('Nenhuma categoria encontrada.',{exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('INATIVO');await expect(page.getByRole('button',{name:'Ativar Categoria teste',exact:true})).toBeVisible();page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Ativar Categoria teste',exact:true}).click();await expect(page.getByText('Nenhuma categoria encontrada.',{exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('ATIVO');page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Excluir Categoria teste',exact:true}).click();await expect(page.getByText('Nenhuma categoria encontrada.',{exact:true})).toBeVisible();expect(state.writes.at(-1).method).toBe('DELETE');
});
test('categorias erro preserva entrada e descarte pode ser cancelado', async ({page}) => {
 const state=await setup(page);await navigate(page,'Categorias');await page.getByRole('button',{name:'Editar Categoria teste',exact:true}).click();
 await page.getByLabel('Dias de alerta de validade',{exact:true}).fill('-1');await page.getByRole('button',{name:'Salvar categoria',exact:true}).click();await expect(page.getByLabel('Dias de alerta de validade',{exact:true})).toHaveAttribute('aria-invalid','true');expect(state.writes).toHaveLength(0);
 await page.getByLabel('Dias de alerta de validade',{exact:true}).fill('3');await page.getByLabel('Descrição *',{exact:true}).fill('Edição preservada');state.categoryFailure=412;await page.getByRole('button',{name:'Salvar categoria',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Outra pessoa');await expect(page.getByLabel('Descrição *',{exact:true})).toHaveValue('Edição preservada');
 page.once('dialog',d=>d.dismiss());await page.getByRole('navigation',{name:'Principal'}).getByRole('link',{name:'Produtos',exact:true}).click();await expect(page.getByLabel('Descrição *',{exact:true})).toHaveValue('Edição preservada');
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Voltar à lista',exact:true}).click();await expect(page.getByRole('heading',{name:'Categorias de produtos',exact:true}).last()).toBeVisible();
});
test('categorias pagina/ordena/exporta filtros e respeita somente consulta em 360/768/1280', async ({page}) => {
 const categories=Array.from({length:51},(_,i)=>({...categoryRow,id:String(i+100),descricao:'Categoria '+String(i).padStart(2,'0'),pode_excluir:false}));
 const state=await setup(page,{categories,categoryCaps:{editar:false,ciclo_vida:false}});await navigate(page,'Categorias');
 await expect(page.getByRole('button',{name:'Incluir categoria',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Excluir Categoria 00',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Excluir Categoria 00',exact:true})).toHaveAttribute('title',/vínculos/);
 for(const width of [360,768,1280]){await page.setViewportSize({width,height:900});expect(await page.locator('html').evaluate(el=>el.scrollWidth)).toBe(width);await expect(page.getByRole('region',{name:'Categorias de produtos',exact:true})).toBeVisible();}
 await page.getByRole('button',{name:'Próxima',exact:true}).click();await expect(page.getByRole('button',{name:'Visualizar Categoria 50',exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'Ordenação',exact:true}).selectOption('desc');await expect(page.getByRole('button',{name:'Visualizar Categoria 50',exact:true})).toBeVisible();
 await page.getByLabel('Buscar categoria',{exact:true}).fill('Categoria 50');await page.getByRole('button',{name:'Buscar',exact:true}).click();await expect(page.getByText('1 categorias · página 1',{exact:true})).toBeVisible();
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Exportar CSV',exact:true}).click();expect((await download).suggestedFilename()).toBe('categorias.csv');expect(state.categoryCsv.at(-1)).toContain('q=Categoria+50');expect(state.categoryCsv.at(-1)).toContain('offset=0');expect(state.writes).toHaveLength(0);
});
async function expectReadableScroller(page, label, minimumWidth = 840) {
  const wrapper = page.locator(`.table-wrap[aria-label="${label}"]`);
  await expect(wrapper).toBeVisible();
  await expect(wrapper).toHaveAttribute('tabindex', '0');
  const size = await wrapper.evaluate(element => {
    const table = element.querySelector('table');
    return {
      viewport: element.clientWidth, content: element.scrollWidth, table: table.getBoundingClientRect().width,
      product: table.querySelector('tbody th').getBoundingClientRect().width,
      rowHeight: table.querySelector('tbody tr').getBoundingClientRect().height,
      headers: [...table.querySelectorAll('thead th')].map(cell => cell.getBoundingClientRect().height),
    };
  });
  expect(size.content).toBeGreaterThan(size.viewport);
  expect(size.table).toBeGreaterThanOrEqual(minimumWidth);
  expect(size.product).toBeGreaterThanOrEqual(220);
  expect(size.rowHeight).toBeLessThan(180);
  expect(size.headers.every(height => height < 60)).toBe(true);
  await wrapper.focus();
  await wrapper.press('ArrowRight');
  await expect.poll(() => wrapper.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await wrapper.evaluate(element => { element.scrollLeft = 0; });
}
async function fillReceipt(page) {
  await page.getByRole('button', { name: 'Novo recebimento', exact: true }).click();
  await page.getByLabel('Fornecedor *', { exact: true }).selectOption('13');
  await page.getByLabel('Número da nota *', { exact: true }).fill('NF-DEMO-20');
  await page.getByLabel('Valor total da nota (R$)', { exact: true }).fill('80,00');
  const item = page.getByRole('group', { name: 'Item 1', exact: true });
  await item.getByLabel('Produto *', { exact: true }).selectOption(productId);
  await item.getByLabel('Quantidade (kg) *', { exact: true }).fill('20');
  await item.getByLabel('Valor unitário (R$) *', { exact: true }).fill('4,00');
  await item.getByLabel('Lote', { exact: true }).fill('ARROZ-20');
  await item.getByLabel('Validade *', { exact: true }).fill('2030-12-31');
  await item.getByLabel('Local de destino *', { exact: true }).selectOption('14');
  await item.getByLabel('Aspecto da embalagem *', { exact: true }).fill('Íntegra');
}

test('produto usa IDs opacos, revisão exata e decimais em português sem perder a edição', async ({ page }) => {
  const state = await setup(page);
  await navigate(page, 'Produtos');
  await expect(page.getByRole('heading', { name: 'Produtos e alimentos' })).toBeVisible();
  await page.screenshot({ path: 'test-results/produtos-1280.png', fullPage: true });
  await page.getByRole('button', { name: 'Editar Arroz branco', exact: true }).click();
  await expect(page.getByLabel('Estoque mínimo *', { exact: true })).toHaveValue('2,5');
  await page.getByLabel('Nome do produto *', { exact: true }).fill('Arroz agulhinha');
  await page.getByLabel('Estoque mínimo *', { exact: true }).fill('6,25');
  state.productFailure = 412;
  await page.getByRole('button', { name: 'Salvar produto', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Outra pessoa alterou');
  await expect(page.getByLabel('Nome do produto *', { exact: true })).toHaveValue('Arroz agulhinha');
  await page.getByRole('button', { name: 'Salvar produto', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Produto salvo com sucesso.');
  expect(state.writes[1].path).toBe(`/api/unidades/${unit}/produtos/${productId}`);
  expect(state.writes[1].body.revisao).toBe('9007199254741003');
  expect(state.writes[1].body.estoque_minimo).toBe('6.25');
  expect(Object.keys(state.writes[1].body)).not.toContain('id');
  await page.getByRole('button', { name: 'Voltar aos produtos', exact: true }).click();
  await page.getByLabel('Buscar produto', { exact: true }).fill('agulhinha');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await expect(page.getByRole('table')).toContainText('Arroz agulhinha');
  expect(await page.locator('main').innerText()).not.toContain(productId);
});

test('cadastrar produto envia somente o contrato de cadastro e reabre dados persistidos pelo transporte', async ({ page }) => {
  const state = await setup(page, { products: [] });
  await navigate(page, 'Produtos');
  await page.getByRole('button', { name: 'Novo produto', exact: true }).click();
  await page.getByLabel('Nome do produto *', { exact: true }).fill('Arroz branco');
  await page.getByLabel('Apresentação de compra *', { exact: true }).fill('Pacote de 5 kg');
  await page.getByLabel('Quantidade da apresentação *', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Salvar produto', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Produto salvo com sucesso.');
  expect(state.writes[0].method).toBe('POST');
  expect(state.writes[0].body.estoque_minimo).toBe('0');
  expect(state.writes[0].body).not.toHaveProperty('revisao');
  await page.getByRole('button', { name: 'Voltar aos produtos', exact: true }).click();
  await page.getByRole('button', { name: 'Editar Arroz branco', exact: true }).click();
  await expect(page.getByLabel('Quantidade da apresentação *', { exact: true })).toHaveValue('5');
});

test('inativação exige confirmação, preservando a edição ao cancelar', async ({ page }) => {
  const state = await setup(page, { capabilities: { produto_ciclo_vida: true } });
  await navigate(page, 'Produtos');
  await page.getByRole('button', { name: 'Editar Arroz branco', exact: true }).click();
  await page.getByRole('combobox', { name: 'Situação', exact: true }).selectOption('INATIVO');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Salvar produto', exact: true }).click();
  expect(state.writes).toEqual([]);
  await expect(page.getByRole('combobox', { name: 'Situação', exact: true })).toHaveValue('INATIVO');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Salvar produto', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Produto salvo com sucesso.');
  expect(state.writes).toHaveLength(1);
  expect(state.writes[0].body.status).toBe('INATIVO');
});

test('compra preserva UUID no retry de confirmação e consulta o saldo retornado pela API', async ({ page }) => {
  const state = await setup(page, { confirmFailures: [503] });
  await navigate(page, 'Recebimentos');
  await fillReceipt(page);
  await page.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Nota NF-DEMO-20', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/recebimento-1280.png', fullPage: true });
  expect(state.writes[0].body.itens[0].produto_id).toBe(productId);
  expect(state.writes[0].body.itens[0].valor_unitario).toBe('4.00');
  expect(state.writes[0].body.itens[0].temperatura).toBeNull();
  page.on('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Confirmar recebimento', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Tente novamente');
  await page.getByRole('button', { name: 'Confirmar recebimento', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Recebimento confirmado');
  expect(state.confirmKeys).toHaveLength(2);
  expect(state.confirmKeys[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(state.confirmKeys[0]).toBe(state.confirmKeys[1]);
  await expect(page.getByRole('button', { name: 'Confirmar recebimento', exact: true })).toHaveCount(0);
  await navigate(page, 'Saldo');
  await expect(page.getByRole('table')).toContainText('20 kg');
  await expect(page.getByRole('table')).toContainText('ARROZ-20');
  await page.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(otherUnit);
  await expect(page.getByText('Nenhum saldo registrado nesta unidade.', { exact: true })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(0);
});

test('nota divergente requer aprovação com motivo e não confirma ao aprovar', async ({ page }) => {
  const state = await setup(page, { receipts: [receipt({ total_nota: '90' })], capabilities: { recebimento_escrever: false, divergencia_aprovar: true } });
  await navigate(page, 'Recebimentos');
  await page.getByRole('button', { name: 'Visualizar nota NF-DEMO-20', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirmar recebimento', exact: true })).toBeDisabled();
  await page.getByLabel('Motivo da aprovação', { exact: true }).fill('Diferença conferida com o fornecedor');
  await page.getByRole('button', { name: 'Aprovar divergência', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('ainda precisa ser confirmada');
  expect(state.writes[0].body).toEqual({ motivo: 'Diferença conferida com o fornecedor' });
  expect(state.confirmKeys).toEqual([]);
});

test('leitor consulta sem receber controles de escrita habilitados', async ({ page }) => {
  const state = await setup(page, { receipts: [receipt()], capabilities: { produto_escrever: false, recebimento_escrever: false, divergencia_aprovar: false } });
  await navigate(page, 'Produtos');
  await expect(page.getByRole('button', { name: 'Novo produto', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Visualizar Arroz branco', exact: true }).click();
  await expect(page.getByLabel('Nome do produto *', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Salvar produto', exact: true })).toBeDisabled();
  await navigate(page, 'Recebimentos');
  await expect(page.getByRole('button', { name: 'Novo recebimento', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Visualizar nota NF-DEMO-20', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Confirmar recebimento', exact: true })).toBeDisabled();
  expect(state.writes).toEqual([]);
});

test('troca de seção e unidade preserva rascunho quando descarte é recusado', async ({ page }) => {
  await setup(page);
  await navigate(page, 'Produtos');
  await page.getByRole('button', { name: 'Novo produto', exact: true }).click();
  await page.getByLabel('Nome do produto *', { exact: true }).fill('Produto ainda não salvo');
  page.on('dialog', dialog => dialog.dismiss());
  await navigate(page, 'Recebimentos');
  await expect(page.getByLabel('Nome do produto *', { exact: true })).toHaveValue('Produto ainda não salvo');
  await page.getByRole('combobox', { name: 'Unidade', exact: true }).selectOption(otherUnit);
  await expect(page.getByRole('combobox', { name: 'Unidade', exact: true })).toHaveValue(unit);
});

test('recusa pede motivo e avisa que o item não será creditado', async ({ page }) => {
  await setup(page);
  await navigate(page, 'Recebimentos');
  await fillReceipt(page);
  const item = page.getByRole('group', { name: 'Item 1', exact: true });
  await item.getByRole('combobox', { name: 'Conformidade *', exact: true }).selectOption('RECUSADO');
  await expect(item.getByText('Item recusado: ficará registrado sem crédito no estoque.', { exact: true })).toBeVisible();
  await expect(item.getByLabel('Motivo *', { exact: true })).toHaveAttribute('required', '');
  await item.getByLabel('Motivo *', { exact: true }).fill('Embalagem danificada');
  await page.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Detalhes do recebimento' })).toContainText('Recusado');
  await expect(page.getByRole('region', { name: 'Detalhes do recebimento' })).toContainText('Embalagem danificada');
});

test('produto e recebimento cabem em 360px com tabelas roláveis', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  await setup(page);
  await navigate(page, 'Produtos');
  await expect(page.getByRole('table')).toBeVisible();
  await expectReadableScroller(page, 'Lista de produtos');
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 360);
  await page.getByRole('button', { name: 'Novo produto', exact: true }).click();
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 360);
  await navigate(page, 'Recebimentos');
  await page.getByRole('button', { name: 'Novo recebimento', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dados da nota', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 360);
  await page.screenshot({ path: 'test-results/estoque-360.png', fullPage: true });
});

test('saldo em 360px mantém produto e lote legíveis com rolagem real e 20 kg', async ({ page }) => {
  const name = 'Arroz branco parboilizado integral para refeições de demonstração do Restaurante Popular';
  const lot = 'DEMONSTRACAO-EST001-RECEBIMENTO-20KG-2026';
  await page.setViewportSize({ width: 360, height: 900 });
  await setup(page, {
    products: [{ ...product, descricao: name }],
    balances: [{ produto_id: productId, produto: name, unidade_medida: 'kg', lote_id: '50', lote: lot, validade: '2030-12-31', camara_id: '14', local: 'Almoxarifado seco de alimentos da unidade de demonstração', quantidade: '20', valor_unitario: '4' }],
  });
  await navigate(page, 'Produtos');
  await expectReadableScroller(page, 'Lista de produtos');
  await page.screenshot({ path: 'test-results/produtos-longos-360.png', fullPage: true });
  await navigate(page, 'Saldo');
  await expect(page.getByRole('table')).toContainText(name);
  await expect(page.getByRole('table')).toContainText('20 kg');
  await expectReadableScroller(page, 'Saldos por lote e local', 960);
  await expect(page.locator('html')).toHaveJSProperty('scrollWidth', 360);
  const wrapper = page.locator('.table-wrap[aria-label="Saldos por lote e local"]');
  await page.screenshot({ path: 'test-results/saldo-longo-360.png', fullPage: true });
  await wrapper.evaluate(element => { element.scrollLeft = element.scrollWidth; });
  await page.screenshot({ path: 'test-results/saldo-quantidade-360.png', fullPage: true });
});

test('produtos da unidade oferecem cadastro local',async({page})=>{
 await setup(page,{products:[]});await navigate(page,'Produtos');
 await expect(page.getByRole('button',{name:'Vincular produto existente',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Novo produto',exact:true})).toBeEnabled();
});
