begin;

set local lock_timeout = '5s';
grant erp_stock_writer to current_user with inherit true;

alter table erp.prato add column unidade_id bigint references erp.unidade(id);
alter table erp.prato_versao add column unidade_id bigint;
alter table erp.prato_item add column unidade_id bigint;

with origem as (
  select entidade_id as prato_id, unidade_id from erp.auditoria_estoque
    where entidade = 'prato' and acao in ('prato_criar','prato_versionar')
  union
  select v.prato_id, p.unidade_id from erp.prato_versao v
    join erp.prato_item i on i.prato_versao_id = v.id join erp.produto p on p.id = i.produto_id
  union
  select v.prato_id, c.unidade_id from erp.cardapio_prato c
    join erp.prato_versao v on v.id = c.prato_versao_id
), atribuicao as (
  select prato_id, min(unidade_id) as unidade_id from origem group by prato_id having count(*) = 1
)
update erp.prato p set unidade_id = a.unidade_id from atribuicao a where p.id = a.prato_id;

do $validacao$
begin
  if exists (select 1 from erp.prato where unidade_id is null) then
    raise exception 'Há pratos sem unidade de origem inequívoca';
  end if;
end;
$validacao$;

-- O ALTER TABLE bloqueia as tabelas enquanto o identificador da unidade é preenchido.
alter table erp.prato_versao disable trigger prato_versao_imutavel;
update erp.prato_versao v set unidade_id = p.unidade_id from erp.prato p where p.id = v.prato_id;
alter table erp.prato_versao enable trigger prato_versao_imutavel;
alter table erp.prato_item disable trigger prato_item_imutavel;
update erp.prato_item i set unidade_id = v.unidade_id from erp.prato_versao v where v.id = i.prato_versao_id;
alter table erp.prato_item enable trigger prato_item_imutavel;

alter table erp.prato
  alter column unidade_id set not null,
  drop constraint prato_descricao_normalizada_key,
  add unique (unidade_id,id),
  add unique (unidade_id,descricao_normalizada);
alter table erp.prato_versao
  alter column unidade_id set not null,
  add unique (unidade_id,id),
  add foreign key (unidade_id,prato_id) references erp.prato(unidade_id,id);
alter table erp.prato_item
  alter column unidade_id set not null,
  add foreign key (unidade_id,prato_versao_id) references erp.prato_versao(unidade_id,id),
  add foreign key (unidade_id,produto_id) references erp.produto(unidade_id,id),
  add foreign key (unidade_id,unidade_medida_id) references erp.unidade_medida(unidade_id,id);
alter table erp.cardapio_prato
  add foreign key (unidade_id,prato_versao_id) references erp.prato_versao(unidade_id,id);

drop index erp.prato_versao_chave_criacao_idx;
create unique index prato_versao_chave_criacao_idx on erp.prato_versao(unidade_id,criado_por,chave_criacao)
  where chave_criacao is not null;

do $patch$
declare
  tabela text;
  fonte text;
begin
  foreach tabela in array array['prato','prato_versao','prato_item'] loop
    execute format('alter policy ficha_leitura on erp.%I using (erp_private.estoque_vinculado(unidade_id))', tabela);
    execute format('alter policy ficha_criacao on erp.%I with check (erp_private.estoque_vinculado(unidade_id))', tabela);
  end loop;

  fonte := pg_get_functiondef('erp_private.prato_ficha_web(bigint,text,jsonb)'::regprocedure);
  if strpos(fonte, 'where (cursor_id is null or p.id<cursor_id)') = 0 then
    raise exception 'Contrato incompatível na busca de fichas';
  end if;
  execute replace(fonte,'where (cursor_id is null or p.id<cursor_id)',
    'where p.unidade_id=p_unidade and (cursor_id is null or p.id<cursor_id)');

  fonte := pg_get_functiondef('erp_private.prato_primeira_ficha(bigint,text,jsonb)'::regprocedure);
  if strpos(fonte, 'insert into erp.prato(descricao') = 0
    or strpos(fonte, 'where v.criado_por=ator and v.chave_criacao=chave') = 0 then
    raise exception 'Contrato incompatível na operação de ficha';
  end if;
  fonte := replace(fonte, 'resposta := erp_private.prato_ficha_json(erp_private.estoque_id',
    $sql$if not exists (select 1 from erp.prato p where p.unidade_id=p_unidade and p.id=erp_private.estoque_id(p_dados->'id')) then
      raise exception 'Ficha técnica indisponível' using errcode='PT404';
    end if;
    resposta := erp_private.prato_ficha_json(erp_private.estoque_id$sql$);
  fonte := replace(fonte, 'where v.criado_por=ator and v.chave_criacao=chave',
    'where v.unidade_id=p_unidade and v.criado_por=ator and v.chave_criacao=chave');
  fonte := replace(fonte, $sql$'erp.prato.criar:'||ator::text$sql$, $sql$'erp.prato.criar:'||p_unidade::text||':'||ator::text$sql$);
  fonte := replace(fonte, 'where v.prato_id=prato', 'where v.unidade_id=p_unidade and v.prato_id=prato');
  fonte := replace(fonte, 'insert into erp.prato(descricao', 'insert into erp.prato(unidade_id,descricao');
  fonte := replace(fonte, $sql$values(erp_private.estoque_texto(p_dados->'descricao'$sql$,
    $sql$values(p_unidade,erp_private.estoque_texto(p_dados->'descricao'$sql$);
  fonte := replace(fonte, 'insert into erp.prato_versao(prato_id', 'insert into erp.prato_versao(unidade_id,prato_id');
  fonte := replace(fonte, 'values(prato,numero,rendimento', 'values(p_unidade,prato,numero,rendimento');
  fonte := replace(fonte, 'insert into erp.prato_item(prato_versao_id', 'insert into erp.prato_item(unidade_id,prato_versao_id');
  execute replace(fonte, 'values(versao,insumo,quantidade', 'values(p_unidade,versao,insumo,quantidade');
end;
$patch$;

alter policy prato_versao_selagem on erp.prato_versao
  using (not selada and erp_private.estoque_vinculado(unidade_id))
  with check (selada and erp_private.estoque_vinculado(unidade_id));

revoke erp_stock_writer from current_user;
commit;
