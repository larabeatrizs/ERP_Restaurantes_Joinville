begin;

grant update(revisao) on erp.inventario to erp_stock_writer;
grant select,update(quantidade_contada,contado_por,contado_em) on erp.inventario_item to erp_stock_writer;
create policy inventario_contagem_leitura on erp.inventario for select to erp_stock_writer
  using (erp_private.estoque_vinculado(unidade_id));
create policy inventario_contagem_revisao on erp.inventario for update to erp_stock_writer
  using (erp_private.estoque_vinculado(unidade_id)) with check (erp_private.estoque_vinculado(unidade_id));
create policy inventario_item_leitura on erp.inventario_item for select to erp_stock_writer
  using (erp_private.estoque_vinculado(unidade_id));
create policy inventario_item_contagem on erp.inventario_item for update to erp_stock_writer
  using (erp_private.estoque_vinculado(unidade_id))
  with check (erp_private.estoque_vinculado(unidade_id));

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;

create function erp_private.inventario_contar(p_unidade bigint,p_inventario bigint,p_dados jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  versao bigint;
  esperada bigint;
  lote bigint;
  camara bigint;
  quantidade numeric(18,6);
  anterior erp.inventario_item;
  marca bigint;
begin
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception 'A gravação exige READ COMMITTED' using errcode='25000';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  if not erp_private.estoque_vinculado(p_unidade) then raise exception 'Unidade indisponível' using errcode='PT404'; end if;
  ator := erp_private.ator_autenticado();
  if not exists (select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id where u.id=ator and p.codigo='ESTOQUISTA') then
    raise exception 'A contagem exige estoquista da unidade' using errcode='PT403';
  end if;

  perform erp_private.estoque_objeto(p_dados,array['revisao','lote_id','camara_id','quantidade']);
  esperada := erp_private.estoque_id(p_dados->'revisao');
  lote := erp_private.estoque_id(p_dados->'lote_id');
  camara := erp_private.estoque_id(p_dados->'camara_id');
  quantidade := erp_private.estoque_decimal(p_dados->'quantidade');
  select i.revisao into versao from erp.inventario i
    where i.unidade_id=p_unidade and i.id=p_inventario for update;
  if not found then raise exception 'Inventário indisponível' using errcode='PT404'; end if;
  if versao<>esperada then raise exception 'Inventário desatualizado' using errcode='PT412'; end if;

  select i.* into anterior from erp.inventario_item i
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario and i.lote_id=lote and i.camara_id=camara;
  if not found then raise exception 'Item indisponível neste inventário' using errcode='PT404'; end if;
  -- As operações de estoque atualizam o saldo da posição antes de gravar o movimento.
  perform 1 from erp.saldo_lote_local s
    where s.unidade_id=p_unidade and s.lote_id=lote and s.camara_id=camara for share;
  if not found then raise exception 'Posição indisponível' using errcode='PT409'; end if;
  select max(m.id) into marca from erp.movimento_estoque m
    where m.unidade_id=p_unidade and m.lote_id=lote and m.camara_id=camara;
  if marca is distinct from anterior.referencia_movimento_id then
    raise exception 'O item exige nova referência e recontagem' using errcode='PT409';
  end if;

  update erp.inventario_item i set quantidade_contada=quantidade,contado_por=ator,contado_em=clock_timestamp()
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario and i.lote_id=lote and i.camara_id=camara;
  update erp.inventario i set revisao=i.revisao+1 where i.unidade_id=p_unidade and i.id=p_inventario
    returning i.revisao into versao;
  insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,antes,depois)
    values(p_unidade,ator,'inventario_contar','inventario',p_inventario,
      jsonb_build_object('lote_id',lote::text,'camara_id',camara::text,'quantidade',anterior.quantidade_contada::text,'revisao',esperada::text),
      jsonb_build_object('lote_id',lote::text,'camara_id',camara::text,'quantidade',quantidade::text,'revisao',versao::text));
  return jsonb_build_object('inventario_id',p_inventario::text,'revisao',versao::text);
end;
$$;

alter function erp_private.inventario_contar(bigint,bigint,jsonb) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.inventario_contar(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_private.inventario_contar(bigint,bigint,jsonb) to authenticated;

create function erp.inventario_contar(p_unidade bigint,p_inventario bigint,p_dados jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.inventario_contar(p_unidade,p_inventario,p_dados)
$$;
revoke all on function erp.inventario_contar(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp.inventario_contar(bigint,bigint,jsonb) to authenticated;
revoke erp_stock_writer from current_user;

commit;
