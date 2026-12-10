begin;

create table erp.produto_fornecedor (
  produto_id bigint not null references erp.produto(id),
  fornecedor_id bigint not null references erp.fornecedor(id),
  primary key(produto_id,fornecedor_id)
);
create index produto_fornecedor_fornecedor_idx on erp.produto_fornecedor(fornecedor_id);
alter table erp.produto_fornecedor enable row level security;
revoke all on erp.produto_fornecedor from public,anon,authenticated,service_role;
grant select,insert,delete on erp.produto_fornecedor to erp_stock_writer;
create policy produto_fornecedor_escritor on erp.produto_fornecedor to erp_stock_writer
  using (exists(select 1 from erp.produto p where p.id=produto_id));

grant select on erp.produto_fornecedor to erp_product_reference_reader;
create policy produto_fornecedor_referencia on erp.produto_fornecedor for select to erp_product_reference_reader using(true);
grant erp_product_reference_reader to current_user;
do $patch$
declare
  fonte text := pg_get_functiondef('erp_private.produto_exclusao_motivo(bigint,bigint)'::regprocedure);
  ponto text := 'if exists(select 1 from erp.entrada_item where produto_id=p_id)';
begin
  if strpos(fonte,ponto)=0 then raise exception 'Ponto de integração de exclusão de produto mudou'; end if;
  execute replace(fonte,ponto,ponto||' or exists(select 1 from erp.produto_fornecedor where produto_id=p_id)');
end;
$patch$;
revoke erp_product_reference_reader from current_user;

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
do $patch$
declare
  fonte text := pg_get_functiondef('erp_private.fornecedor_json(bigint)'::regprocedure);
  ponto text := 'not exists(select 1 from erp.entrada e where e.fornecedor_id=c.id)';
begin
  if strpos(fonte,ponto)=0 then raise exception 'Ponto de integração de exclusão de fornecedor mudou'; end if;
  execute replace(fonte,ponto,ponto||' and not exists(select 1 from erp.produto_fornecedor pf where pf.fornecedor_id=c.id)');
end;
$patch$;
create function erp_private.produto_fornecedores_habituais(p_unidade bigint,p_produto bigint,p_dados jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  revisao bigint;
  esperada bigint;
  fornecedores bigint[];
  anteriores bigint[];
  fornecedor bigint;
  status_fornecedor text;
begin
  if p_dados is not null then
    if current_setting('transaction_isolation')<>'read committed' then
      raise exception 'A gravação exige READ COMMITTED' using errcode='25000';
    end if;
    perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  end if;
  if not erp_private.estoque_vinculado(p_unidade) then raise exception 'Unidade indisponível' using errcode='PT404'; end if;
  ator := erp_private.ator_autenticado();
  if not erp_private.estoque_capacidade(p_unidade,case when p_dados is null then 'PRODUTO_LER' else 'PRODUTO_GERIR' end) then
    raise exception 'Ação não permitida' using errcode='PT403';
  end if;
  if not exists (select 1 from erp.produto_unidade pu where pu.unidade_id=p_unidade and pu.produto_id=p_produto) then
    raise exception 'Produto indisponível nesta unidade' using errcode='PT404';
  end if;
  if p_dados is null then
    select p.revisao, array(select pf.fornecedor_id from erp.produto_fornecedor pf where pf.produto_id=p.id order by pf.fornecedor_id)
      into revisao,anteriores from erp.produto p join erp.produto_unidade pu on pu.produto_id=p.id
      where p.id=p_produto and pu.unidade_id=p_unidade;
    if not found then raise exception 'Produto indisponível nesta unidade' using errcode='PT404'; end if;
    return jsonb_build_object('produto_id',p_produto::text,'revisao',revisao::text,'fornecedores',anteriores::text[]);
  else
    perform erp_private.estoque_objeto(p_dados,array['revisao','fornecedores']);
    esperada := erp_private.estoque_id(p_dados->'revisao');
    if jsonb_typeof(p_dados->'fornecedores') is distinct from 'array' then
      raise exception 'Informe uma lista de fornecedores' using errcode='PT422';
    end if;
    if jsonb_array_length(p_dados->'fornecedores')>100 then raise exception 'Lista acima do limite técnico' using errcode='PT422'; end if;
    select coalesce(array_agg(id order by id),'{}'::bigint[]) into fornecedores
      from (select distinct erp_private.estoque_id(value) id from jsonb_array_elements(p_dados->'fornecedores')) unicos;
    if cardinality(fornecedores)<>jsonb_array_length(p_dados->'fornecedores') then
      raise exception 'Fornecedores repetidos' using errcode='PT422';
    end if;
    select p.revisao into revisao from erp.produto p where p.id=p_produto for update;
    if revisao is null or not exists (select 1 from erp.produto_unidade pu where pu.unidade_id=p_unidade and pu.produto_id=p_produto) then
      raise exception 'Produto indisponível nesta unidade' using errcode='PT404';
    end if;
    if revisao<>esperada then raise exception 'Produto desatualizado' using errcode='PT412'; end if;
  end if;

  select coalesce(array_agg(pf.fornecedor_id order by pf.fornecedor_id),'{}'::bigint[]) into anteriores
    from erp.produto_fornecedor pf where pf.produto_id=p_produto;
  if fornecedores<>anteriores then
    foreach fornecedor in array fornecedores loop
      if fornecedor=any(anteriores) then continue; end if;
      select f.status into status_fornecedor from erp.fornecedor f where f.id=fornecedor for share;
      if status_fornecedor is distinct from 'ATIVO' then
        raise exception 'Fornecedor indisponível' using errcode='PT422';
      end if;
    end loop;
    delete from erp.produto_fornecedor pf where pf.produto_id=p_produto and not (pf.fornecedor_id=any(fornecedores));
    insert into erp.produto_fornecedor(produto_id,fornecedor_id)
      select p_produto,id from unnest(fornecedores) ids(id) where not (id=any(anteriores));
    update erp.produto p set revisao=p.revisao+1 where p.id=p_produto returning p.revisao into revisao;
    insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,antes,depois)
      values(p_unidade,ator,'produto_fornecedores_habituais','produto',p_produto,
        jsonb_build_object('fornecedores',anteriores::text[],'revisao',esperada::text),
        jsonb_build_object('fornecedores',fornecedores::text[],'revisao',revisao::text));
  end if;
  return jsonb_build_object('produto_id',p_produto::text,'revisao',revisao::text,
    'fornecedores',coalesce(fornecedores,anteriores)::text[]);
end;
$$;
alter function erp_private.produto_fornecedores_habituais(bigint,bigint,jsonb) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.produto_fornecedores_habituais(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_private.produto_fornecedores_habituais(bigint,bigint,jsonb) to authenticated;
create function erp.produto_fornecedores_habituais(p_unidade bigint,p_produto bigint,p_dados jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.produto_fornecedores_habituais(p_unidade,p_produto,p_dados)
$$;
revoke all on function erp.produto_fornecedores_habituais(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp.produto_fornecedores_habituais(bigint,bigint,jsonb) to authenticated;
revoke erp_stock_writer from current_user;
commit;
