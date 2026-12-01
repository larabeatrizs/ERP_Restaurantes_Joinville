begin;

set local lock_timeout = '5s';
grant erp_stock_writer to current_user with inherit true;

alter table erp.produto add column unidade_id bigint references erp.unidade(id);
alter table erp.unidade_medida add column unidade_id bigint references erp.unidade(id);
alter table erp.categoria add column unidade_id bigint references erp.unidade(id);

with origem as (
  select produto_id, min(unidade_id) as unidade_id
  from erp.produto_unidade group by produto_id having count(*) = 1
)
update erp.produto p set unidade_id = o.unidade_id from origem o where p.id = o.produto_id;

with origem as (
  select unidade_medida_id as id, unidade_id from erp.produto where unidade_id is not null
  union select unidade_medida_id, unidade_id from erp.entrada_item
  union
  select i.unidade_medida_id, p.unidade_id from erp.prato_item i join erp.produto p on p.id = i.produto_id
  where i.unidade_medida_id is not null and p.unidade_id is not null
  union
  select entidade_id, unidade_id from erp.auditoria_estoque where acao = 'medida_criar'
), atribuicao as (
  select id, min(unidade_id) as unidade_id from origem group by id having count(*) = 1
)
update erp.unidade_medida m set unidade_id = a.unidade_id from atribuicao a where m.id = a.id;

with origem as (
  select categoria_id as id, unidade_id from erp.produto where unidade_id is not null
  union
  select entidade_id, unidade_id from erp.auditoria_estoque where acao = 'categoria_criar'
), atribuicao as (
  select id, min(unidade_id) as unidade_id from origem group by id having count(*) = 1
)
update erp.categoria c set unidade_id = a.unidade_id from atribuicao a where c.id = a.id;

do $validacao$
begin
  if exists (select 1 from erp.produto where unidade_id is null)
     or exists (select 1 from erp.unidade_medida where unidade_id is null)
     or exists (select 1 from erp.categoria where unidade_id is null) then
    raise exception 'Há produtos, medidas ou categorias sem unidade de origem inequívoca';
  end if;
end;
$validacao$;

alter table erp.unidade_medida
  alter column unidade_id set not null,
  drop constraint unidade_medida_descricao_normalizada_key,
  add unique (unidade_id, id),
  add unique (unidade_id, descricao_normalizada);
alter table erp.categoria
  alter column unidade_id set not null,
  drop constraint categoria_descricao_normalizada_key,
  add unique (unidade_id, id),
  add unique (unidade_id, descricao_normalizada);
alter table erp.produto
  alter column unidade_id set not null,
  drop constraint produto_descricao_normalizada_complemento_normalizado_key,
  add unique (unidade_id, id),
  add unique (unidade_id, descricao_normalizada, complemento_normalizado),
  add foreign key (unidade_id, unidade_medida_id) references erp.unidade_medida(unidade_id, id),
  add foreign key (unidade_id, categoria_id) references erp.categoria(unidade_id, id);
alter table erp.produto_unidade
  add foreign key (unidade_id, produto_id) references erp.produto(unidade_id, id);
alter table erp.entrada_item
  add foreign key (unidade_id, unidade_medida_id) references erp.unidade_medida(unidade_id, id);

do $patch$
declare
  tabela text;
  alvo record;
  fonte text;
begin
  foreach tabela in array array['produto','unidade_medida','categoria'] loop
    execute format('drop policy estoque_global on erp.%I', tabela);
    execute format('create policy catalogo_unidade on erp.%I for all to erp_stock_writer
      using (erp_private.estoque_vinculado(unidade_id)) with check (erp_private.estoque_vinculado(unidade_id))', tabela);
  end loop;

  for alvo in select * from (values
    ('medida_operacao', 'unidade_medida', 'sigla', 'v_sigla'),
    ('categoria_operacao', 'categoria', 'descricao', 'v_descricao')
  ) as operacoes(funcao, tabela, coluna, valor) loop
    fonte := pg_get_functiondef(('erp_private.' || alvo.funcao || '(bigint,text,jsonb)')::regprocedure);
    if strpos(fonte, 'where c.status=filtro') = 0 or strpos(fonte, 'where c.id=v_id') = 0
      or strpos(fonte, alvo.tabela || ' as c(' || alvo.coluna) = 0
      or strpos(fonte, 'values(' || alvo.valor) = 0 then
      raise exception 'Contrato incompatível em %', alvo.funcao;
    end if;
    fonte := replace(fonte, 'where c.status=filtro', 'where c.unidade_id=p_unidade and c.status=filtro');
    fonte := replace(fonte, 'where c.id=v_id', 'where c.unidade_id=p_unidade and c.id=v_id');
    fonte := replace(fonte, alvo.tabela || ' as c(' || alvo.coluna, alvo.tabela || ' as c(unidade_id,' || alvo.coluna);
    execute replace(fonte, 'values(' || alvo.valor, 'values(p_unidade,' || alvo.valor);
  end loop;

  fonte := pg_get_functiondef('erp_private.estoque_operacao(bigint,text,jsonb)'::regprocedure);
  if strpos(fonte, 'produto as novo(descricao') = 0
    or strpos(fonte, $sql$values(erp_private.estoque_texto(p_dados->'descricao',1,200)$sql$) = 0 then
    raise exception 'Contrato incompatível no cadastro do produto';
  end if;
  fonte := replace(fonte, $sql$from erp.unidade_medida um where um.status='ATIVO'$sql$,
    $sql$from erp.unidade_medida um where um.unidade_id=p_unidade and um.status='ATIVO'$sql$);
  fonte := replace(fonte, $sql$from erp.categoria c where c.status='ATIVO'$sql$,
    $sql$from erp.categoria c where c.unidade_id=p_unidade and c.status='ATIVO'$sql$);
  fonte := replace(fonte, 'where unidade_medida.id=medida and status=', 'where unidade_medida.unidade_id=p_unidade and unidade_medida.id=medida and status=');
  fonte := replace(fonte, 'from erp.categoria c where c.id=categoria', 'from erp.categoria c where c.unidade_id=p_unidade and c.id=categoria');
  fonte := replace(fonte, 'produto as novo(descricao', 'produto as novo(unidade_id,descricao');
  execute replace(fonte, $sql$values(erp_private.estoque_texto(p_dados->'descricao',1,200)$sql$,
    $sql$values(p_unidade,erp_private.estoque_texto(p_dados->'descricao',1,200)$sql$);

  -- Versões antigas da interface podem consultar o endpoint, sem listar ou vincular produtos alheios.
  fonte := pg_get_functiondef('erp_private.catalogo_unidade(bigint,text,jsonb)'::regprocedure);
  fonte := replace(fonte, $sql$where p.status='ATIVO' and um.status=$sql$,
    $sql$where p.unidade_id=p_unidade and p.status='ATIVO' and um.status=$sql$);
  execute replace(fonte, 'from erp.produto p where p.id=produto_id', 'from erp.produto p where p.unidade_id=p_unidade and p.id=produto_id');

  fonte := pg_get_functiondef('erp_private.prato_ficha_web(bigint,text,jsonb)'::regprocedure);
  if strpos(fonte, $sql$where p.status='ATIVO' and c.tipo_item$sql$) = 0 then
    raise exception 'Contrato incompatível na busca de insumos da ficha';
  end if;
  execute replace(fonte, $sql$where p.status='ATIVO' and c.tipo_item$sql$,
    $sql$where p.unidade_id=p_unidade and p.status='ATIVO' and c.tipo_item$sql$);

  fonte := pg_get_functiondef('erp_private.prato_primeira_ficha(bigint,text,jsonb)'::regprocedure);
  if strpos(fonte, $sql$insumo := erp_private.estoque_id(item->'produto_id');$sql$) = 0 then
    raise exception 'Contrato incompatível nos itens da ficha';
  end if;
  execute replace(fonte, $sql$insumo := erp_private.estoque_id(item->'produto_id');$sql$, $sql$
    insumo := erp_private.estoque_id(item->'produto_id');
    if not exists (select 1 from erp.produto p where p.id=insumo and p.unidade_id=p_unidade) then
      raise exception 'Insumo indisponível nesta unidade' using errcode='PT422';
    end if;$sql$);
end;
$patch$;

revoke erp_stock_writer from current_user;
commit;
