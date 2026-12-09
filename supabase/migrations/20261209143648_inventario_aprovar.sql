begin;

alter table erp.inventario add column aprovado_por uuid references erp.usuario(id),
  add column aprovado_em timestamptz,
  add constraint inventario_aprovacao_check check ((aprovado_por is null)=(aprovado_em is null));
create index inventario_aprovador_idx on erp.inventario(aprovado_por);

alter table erp.movimento_estoque add column inventario_id bigint,
  add constraint movimento_inventario_fk foreign key(unidade_id,inventario_id,lote_id,camara_id)
    references erp.inventario_item(unidade_id,inventario_id,lote_id,camara_id),
  drop constraint movimento_origem_check,
  add constraint movimento_origem_check check (
    num_nonnulls(entrada_item_id,requisicao_item_id,perda_id,inventario_id)=1
    and (inventario_id is not null or (entrada_item_id is not null and quantidade_delta>0)
      or (entrada_item_id is null and quantidade_delta<0))
  );
create unique index movimento_inventario_item_idx on erp.movimento_estoque(unidade_id,inventario_id,lote_id,camara_id)
  where inventario_id is not null;

grant update(aprovado_por,aprovado_em) on erp.inventario to erp_stock_writer;
grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;

create function erp_private.inventario_aprovar(p_unidade bigint,p_inventario bigint,p_revisao bigint)
returns jsonb language plpgsql volatile security definer set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  atual erp.inventario;
  instante timestamptz;
  competencia date;
  ajustes bigint;
begin
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception 'A gravação exige READ COMMITTED' using errcode='25000';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  if not erp_private.estoque_vinculado(p_unidade) then raise exception 'Unidade indisponível' using errcode='PT404'; end if;
  ator := erp_private.ator_autenticado();
  if not exists (select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id
    where u.id=ator and p.codigo='GESTOR_UNIDADE') then
    raise exception 'A aprovação exige gestor da unidade' using errcode='PT403';
  end if;
  if p_revisao is null or p_revisao<=0 then raise exception 'Revisão inválida' using errcode='PT422'; end if;
  competencia := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
  perform erp_private.estoque_periodo_exigir_aberto(p_unidade,competencia);

  select i.* into atual from erp.inventario i where i.unidade_id=p_unidade and i.id=p_inventario for update;
  if not found then raise exception 'Inventário indisponível' using errcode='PT404'; end if;
  if atual.aprovado_em is not null then raise exception 'Inventário já encerrado' using errcode='PT409'; end if;
  if atual.revisao<>p_revisao then raise exception 'Inventário desatualizado' using errcode='PT412'; end if;
  if exists (select 1 from erp.inventario_item i
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario and i.contado_por=ator) then
    raise exception 'Quem contou não pode aprovar o inventário' using errcode='PT403';
  end if;
  if exists (select 1 from erp.inventario_item i
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario and i.quantidade_contada is null) then
    raise exception 'Há posições sem contagem' using errcode='PT409';
  end if;

  perform s.lote_id from erp.saldo_lote_local s join erp.inventario_item i using (unidade_id,lote_id,camara_id)
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario order by s.lote_id,s.camara_id for update of s;
  if exists (
    select 1 from erp.inventario_item i left join erp.saldo_lote_local s using (unidade_id,lote_id,camara_id)
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario
      and (s.quantidade is distinct from i.quantidade_referencia or i.referencia_movimento_id is distinct from (
        select max(m.id) from erp.movimento_estoque m where m.unidade_id=i.unidade_id and m.lote_id=i.lote_id and m.camara_id=i.camara_id
      ))
  ) then raise exception 'Há posições que exigem recontagem' using errcode='PT409'; end if;

  instante := clock_timestamp();
  if (instante at time zone 'America/Sao_Paulo')::date<>competencia then
    raise exception 'O dia do ajuste mudou. Confirme novamente' using errcode='PT409';
  end if;
  update erp.saldo_lote_local s set quantidade=i.quantidade_contada
    from erp.inventario_item i where i.unidade_id=p_unidade and i.inventario_id=p_inventario
      and (s.unidade_id,s.lote_id,s.camara_id)=(i.unidade_id,i.lote_id,i.camara_id)
      and i.quantidade_contada<>i.quantidade_referencia;
  insert into erp.movimento_estoque(unidade_id,inventario_id,lote_id,camara_id,quantidade_delta,valor_unitario_snapshot,ator_id,ocorrido_em)
    select i.unidade_id,p_inventario,i.lote_id,i.camara_id,i.quantidade_contada-i.quantidade_referencia,
      i.valor_unitario_referencia,ator,instante
    from erp.inventario_item i where i.unidade_id=p_unidade and i.inventario_id=p_inventario
      and i.quantidade_contada<>i.quantidade_referencia;
  get diagnostics ajustes = row_count;
  update erp.inventario i set aprovado_por=ator,aprovado_em=instante,revisao=i.revisao+1
    where i.unidade_id=p_unidade and i.id=p_inventario returning i.* into atual;
  insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,depois)
    values(p_unidade,ator,'inventario_aprovar','inventario',p_inventario,
      jsonb_build_object('revisao',atual.revisao::text,'ajustes',ajustes,'aprovado_em',instante));
  return jsonb_build_object('inventario_id',p_inventario::text,'revisao',atual.revisao::text);
end;
$$;
alter function erp_private.inventario_aprovar(bigint,bigint,bigint) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.inventario_aprovar(bigint,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.inventario_aprovar(bigint,bigint,bigint) to authenticated;
create function erp.inventario_aprovar(p_unidade bigint,p_inventario bigint,p_revisao bigint)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.inventario_aprovar(p_unidade,p_inventario,p_revisao)
$$;
revoke all on function erp.inventario_aprovar(bigint,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp.inventario_aprovar(bigint,bigint,bigint) to authenticated;

do $patch$
declare
  contar text := pg_get_functiondef('erp_private.inventario_contar(bigint,bigint,jsonb)'::regprocedure);
  consultar text := pg_get_functiondef('erp_private.inventario_consultar(bigint,bigint,integer)'::regprocedure);
  extrato text := pg_get_functiondef('erp_private.estoque_extrato(bigint,text,jsonb)'::regprocedure);
  trava text := 'i.id=p_inventario for update';
  origem text := 'else ''REQUISICAO_RAPIDA'' end as origem';
  tipos text := '(''ENTRADA'',''REQUISICAO_RAPIDA'',''PERDA'')';
begin
  if strpos(contar,trava)=0 or strpos(consultar,'perfil=''ESTOQUISTA''')=0
    or strpos(extrato,origem)=0 or strpos(extrato,tipos)=0 then
    raise exception 'Pontos de integração do inventário mudaram';
  end if;
  execute replace(contar,trava,'i.id=p_inventario and i.aprovado_em is null for update');
  execute replace(consultar,'perfil=''ESTOQUISTA''','(perfil=''ESTOQUISTA'' and atual.aprovado_em is null)');
  execute replace(replace(extrato,tipos,'(''ENTRADA'',''REQUISICAO_RAPIDA'',''PERDA'',''INVENTARIO'')'),
    origem,'when m.inventario_id is not null then ''INVENTARIO'' '||origem);
end;
$patch$;

revoke erp_stock_writer from current_user;
commit;
