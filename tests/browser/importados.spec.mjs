import{test,expect}from'@playwright/test';
const origin={arquivo:'fixture.xlsx',sha256:'a'.repeat(64),aba:'RP1',linha:15,apresentacao:'1KG',observacao:'CARIOCA'};
const source={id:'1',descricao:'Feijão preto',origens:[origin,{...origin,aba:'RP2'}]};
test('nome importado requer preenchimento manual e revisão antes de criar produto sem saldo',async({page},testInfo)=>{
 const writes=[];let pending=[source];
 await page.route('https://auth-ficticio.supabase.co/**',r=>r.fulfill({json:r.request().url().includes('/token')?{access_token:'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0ZSJ9.ficticio',refresh_token:'ficticio',token_type:'bearer',expires_in:3600,user:{id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated'}}:{id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated'}}));
 await page.route('**/api/**',r=>{const req=r.request(),u=new URL(req.url());const ok=json=>r.fulfill({json});
  if(u.pathname==='/api/auth/login')return ok({access_token:'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0ZSJ9.ficticio',refresh_token:'ficticio'});
  if(u.pathname==='/api/me')return ok({nome:'Pessoa de teste'});
  if(u.pathname==='/api/unidades')return ok({unidades:[{id:'1',codigo:'RP1',nome:'Unidade A'}]});
  if(u.pathname.endsWith('/estoque/contexto'))return ok({medidas:[{id:'1',sigla:'KG',descricao:'Quilograma'}],categorias:[{id:'1',descricao:'Grãos',armazenamento_padrao:'SECO'}],fornecedores:[],locais:[],capacidades:{produto_escrever:true,produto_ciclo_vida:false,recebimento_escrever:false,divergencia_aprovar:false}});
  if(u.pathname.endsWith('/produtos-importados'))return ok({total:pending.length,itens:pending});
  if(u.pathname.endsWith('/produtos-importados/1/concluir')){const body=req.postDataJSON();writes.push({path:u.pathname,body});pending=[];return ok({produto:{...body,id:'10',revisao:'1',unidade_sigla:'KG',categoria_descricao:'Grãos',pode_excluir:true,motivo_exclusao:null}});}
  if(u.pathname.endsWith('/produtos'))return ok({total:0,produtos:[]});if(u.pathname.endsWith('/estoque/saldos'))return ok({saldos:[]});return r.fulfill({status:404,json:{error:{code:'NOT_FOUND'}}});
 });
 await page.goto('/');await page.getByLabel('Nome de usuário',{exact:true}).fill('teste');await page.getByLabel('Senha',{exact:true}).fill('Abcdef1!');await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.getByLabel('Unidade de acesso',{exact:true}).selectOption('1');await page.getByRole('button',{name:'Acessar unidade'}).click();await page.getByRole('link',{name:'Produtos',exact:true}).click();
 await page.getByRole('button',{name:'Importados para completar',exact:true}).click();
 const listing=page.getByRole('region',{name:'Nomes importados'});
 await expect(listing.getByRole('columnheader',{name:'Apresentação na planilha'})).toBeVisible();
 await expect(listing.getByRole('cell',{name:'1KG',exact:true})).toBeVisible();
 await expect(listing).not.toContainText('linha 15');
 await expect(page.getByRole('rowheader',{name:'Feijão preto',exact:true})).toBeVisible();for(const width of [1280,360]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:testInfo.outputPath(`importados-${width}.png`),fullPage:true});}await page.setViewportSize({width:1280,height:900});await page.getByRole('button',{name:'Completar cadastro Feijão preto',exact:true}).click();
 await expect(page.getByText(/RP1 · linha 15/)).toBeVisible();
 await expect(page.getByLabel('Nome do produto *',{exact:true})).toHaveValue('Feijão preto');await expect(page.getByRole('combobox',{name:/^Categoria/})).toHaveValue('');await expect(page.getByLabel('Unidade de medida *',{exact:true})).toHaveValue('');await expect(page.getByRole('button',{name:'Salvar produto',exact:true})).toBeDisabled();
 await page.getByRole('combobox',{name:/^Categoria/}).selectOption('1');await page.getByLabel('Unidade de medida *',{exact:true}).selectOption('1');await page.getByLabel('Apresentação de compra *',{exact:true}).fill('Pacote de 1 kg');await page.getByLabel('Quantidade da apresentação *',{exact:true}).fill('1');await page.getByLabel('Revisei a perecibilidade e o armazenamento deste produto').check();await page.getByRole('button',{name:'Salvar produto',exact:true}).click();await expect(page.getByText('Produto salvo com sucesso.')).toBeVisible();
 expect(writes).toHaveLength(1);expect(writes[0].body.descricao).toBe('Feijão preto');expect(writes[0].body.complemento).toBe('');expect(writes[0].path).toContain('/produtos-importados/1/concluir');expect(writes[0].body).not.toHaveProperty('preco');expect(writes[0].body).not.toHaveProperty('quantidade_estoque');
 await page.getByRole('button',{name:'Voltar aos produtos',exact:true}).click();await page.getByRole('button',{name:'Importados para completar',exact:true}).click();await expect(page.getByText('Nenhum cadastro pendente nesta pesquisa.')).toBeVisible();
});
