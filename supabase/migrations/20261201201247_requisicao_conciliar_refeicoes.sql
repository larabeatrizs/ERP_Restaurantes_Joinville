begin;

create table erp.requisicao_conciliacao (
  unidade_id bigint not null,
  requisicao_item_id bigint not null,
  revisao bigint not null check (revisao>1),
  primary key (unidade_id,requisicao_item_id),
  foreign key (unidade_id,requisicao_item_id) references erp.requisicao_item(unidade_id,id)
);

create table erp.requisicao_refeicao (
  unidade_id bigint not null,
  requisicao_item_id bigint not null,
  cardapio_refeicao_id bigint not null,
  quantidade numeric(18,6) not null check (quantidade>0),
  primary key (unidade_id,requisicao_item_id,cardapio_refeicao_id),
  foreign key (unidade_id,requisicao_item_id) references erp.requisicao_conciliacao(unidade_id,requisicao_item_id),
  foreign key (unidade_id,cardapio_refeicao_id) references erp.cardapio_refeicao(unidade_id,id)
);
create index requisicao_refeicao_destino_idx on erp.requisicao_refeicao(unidade_id,cardapio_refeicao_id);

alter table erp.requisicao_conciliacao enable row level security;
alter table erp.requisicao_refeicao enable row level security;
revoke all on erp.requisicao_conciliacao,erp.requisicao_refeicao from public,anon,authenticated,service_role;
grant select,insert on erp.requisicao_conciliacao to erp_stock_writer;
grant update(revisao) on erp.requisicao_conciliacao to erp_stock_writer;
grant select,insert,delete on erp.requisicao_refeicao to erp_stock_writer;
create policy requisicao_conciliacao_unidade on erp.requisicao_conciliacao to erp_stock_writer
  using (erp_private.estoque_vinculado(unidade_id)) with check (erp_private.estoque_vinculado(unidade_id));
create policy requisicao_refeicao_unidade on erp.requisicao_refeicao to erp_stock_writer
  using (erp_private.estoque_vinculado(unidade_id)) with check (erp_private.estoque_vinculado(unidade_id));

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.requisicao_conciliar(p_unidade bigint,p_item bigint,p_dados jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  origem record;
  destino jsonb;
  refeicao bigint;
  quantidade numeric(18,6);
  total numeric := 0;
  revisao bigint;
  atual jsonb;
  proposto jsonb := '[]'::jsonb;
  resposta jsonb;
begin
  if p_dados is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  end if;
  if not erp_private.estoque_vinculado(p_unidade) then
    raise exception 'Unidade indisponível' using errcode='PT404';
  end if;
  if not erp_private.estoque_capacidade(p_unidade,'REQUISICAO_CONFERIR') then
    raise exception 'Conciliação não permitida' using errcode='PT403';
  end if;
  ator := erp_private.ator_autenticado();

  select r.id as requisicao_id,r.solicitante_id,r.data_movimento,i.quantidade
    into origem from erp.requisicao_item i
    join erp.requisicao_rapida r on r.unidade_id=i.unidade_id and r.id=i.requisicao_id
    where i.unidade_id=p_unidade and i.id=p_item;
  if not found then raise exception 'Item indisponível' using errcode='PT404'; end if;

  if p_dados is not null then
    if origem.solicitante_id=ator then raise exception 'Conciliação não permitida' using errcode='PT403'; end if;
    perform erp_private.estoque_periodo_exigir_aberto(p_unidade,origem.data_movimento);
    perform pg_advisory_xact_lock(hashtextextended('erp.requisicao_conciliar:'||p_unidade::text||':'||p_item::text,0));
    perform erp_private.estoque_objeto(p_dados,array['revisao','destinos']);
    if jsonb_typeof(p_dados->'destinos') is distinct from 'array' then
      raise exception 'Destinos inválidos' using errcode='PT422';
    end if;
    if jsonb_array_length(p_dados->'destinos')>100 then raise exception 'Destinos inválidos' using errcode='PT422'; end if;
  end if;

  select coalesce((select c.revisao from erp.requisicao_conciliacao c
    where c.unidade_id=p_unidade and c.requisicao_item_id=p_item),1),
    coalesce((select jsonb_agg(jsonb_build_object('cardapio_refeicao_id',d.cardapio_refeicao_id::text,
      'quantidade',d.quantidade::text) order by d.cardapio_refeicao_id)
      from erp.requisicao_refeicao d where d.unidade_id=p_unidade and d.requisicao_item_id=p_item),'[]'::jsonb)
    into revisao,atual;
  resposta := jsonb_build_object('item_id',p_item::text,'quantidade_retirada',origem.quantidade::text,
    'revisao',revisao::text,'destinos',atual);
  if p_dados is null then return resposta; end if;
  if erp_private.estoque_id(p_dados->'revisao')<>revisao then raise exception 'Revisão alterada' using errcode='PT412'; end if;

  for destino in select a.value from jsonb_array_elements(p_dados->'destinos') a(value) loop
    perform erp_private.estoque_objeto(destino,array['cardapio_refeicao_id','quantidade']);
    refeicao := erp_private.estoque_id(destino->'cardapio_refeicao_id');
    quantidade := erp_private.estoque_decimal(destino->'quantidade');
    if quantidade<=0 or proposto @> jsonb_build_array(jsonb_build_object('cardapio_refeicao_id',refeicao::text)) then
      raise exception 'Destino repetido ou quantidade inválida' using errcode='PT422';
    end if;
    if not exists (
      select 1 from erp.cardapio_refeicao r
      join erp.cardapio_dia d on d.unidade_id=r.unidade_id and d.id=r.cardapio_dia_id
      join erp.cardapio_versao v on v.unidade_id=d.unidade_id and v.id=d.cardapio_versao_id
      where r.unidade_id=p_unidade and r.id=refeicao and v.estado='PUBLICADO'
    ) then raise exception 'Refeição publicada indisponível' using errcode='PT422'; end if;
    total := total+quantidade;
    if total>origem.quantidade then raise exception 'Quantidade distribuída excede a retirada' using errcode='PT422'; end if;
    proposto := proposto || jsonb_build_array(jsonb_build_object('cardapio_refeicao_id',refeicao::text,'quantidade',quantidade::text));
  end loop;
  select coalesce(jsonb_agg(a.value order by (a.value->>'cardapio_refeicao_id')::bigint),'[]'::jsonb)
    into proposto from jsonb_array_elements(proposto) a(value);
  if proposto=atual then return resposta; end if;

  insert into erp.requisicao_conciliacao(unidade_id,requisicao_item_id,revisao) values(p_unidade,p_item,revisao+1)
    on conflict(unidade_id,requisicao_item_id) do update set revisao=excluded.revisao;
  delete from erp.requisicao_refeicao where unidade_id=p_unidade and requisicao_item_id=p_item;
  insert into erp.requisicao_refeicao(unidade_id,requisicao_item_id,cardapio_refeicao_id,quantidade)
    select p_unidade,p_item,(a.value->>'cardapio_refeicao_id')::bigint,(a.value->>'quantidade')::numeric
    from jsonb_array_elements(proposto) a(value);

  insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,antes,depois)
    values(p_unidade,ator,'requisicao_conciliar','requisicao',origem.requisicao_id,resposta,
      resposta || jsonb_build_object('revisao',(revisao+1)::text,'destinos',proposto));
  return resposta || jsonb_build_object('revisao',(revisao+1)::text,'destinos',proposto);
end;
$$;
alter function erp_private.requisicao_conciliar(bigint,bigint,jsonb) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.requisicao_conciliar(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_private.requisicao_conciliar(bigint,bigint,jsonb) to authenticated;

create function erp.requisicao_conciliar(p_unidade bigint,p_item bigint,p_dados jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.requisicao_conciliar(p_unidade,p_item,p_dados)
$$;
revoke all on function erp.requisicao_conciliar(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp.requisicao_conciliar(bigint,bigint,jsonb) to authenticated;
revoke erp_stock_writer from current_user;

commit;
