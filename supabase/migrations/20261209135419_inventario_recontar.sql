begin;

alter table erp.inventario_item add column referencia_atualizada_em timestamptz;
grant update(quantidade_referencia,referencia_movimento_id,referencia_atualizada_em) on erp.inventario_item to erp_stock_writer;
grant erp_stock_writer to current_user;

create or replace function erp_private.inventario_contar(p_unidade bigint,p_inventario bigint,p_dados jsonb)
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
  saldo numeric(18,6);
  atualizar boolean;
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

  atualizar := p_dados ? 'acao';
  if atualizar then
    perform erp_private.estoque_objeto(p_dados,array['revisao','lote_id','camara_id','acao']);
    if p_dados->>'acao' is distinct from 'atualizar_referencia' then
      raise exception 'Ação inválida' using errcode='PT422';
    end if;
  else
    perform erp_private.estoque_objeto(p_dados,array['revisao','lote_id','camara_id','quantidade']);
    quantidade := erp_private.estoque_decimal(p_dados->'quantidade');
  end if;
  esperada := erp_private.estoque_id(p_dados->'revisao');
  lote := erp_private.estoque_id(p_dados->'lote_id');
  camara := erp_private.estoque_id(p_dados->'camara_id');
  select i.revisao into versao from erp.inventario i
    where i.unidade_id=p_unidade and i.id=p_inventario for update;
  if not found then raise exception 'Inventário indisponível' using errcode='PT404'; end if;
  if versao<>esperada then raise exception 'Inventário desatualizado' using errcode='PT412'; end if;

  select i.* into anterior from erp.inventario_item i
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario and i.lote_id=lote and i.camara_id=camara;
  if not found then raise exception 'Item indisponível neste inventário' using errcode='PT404'; end if;
  -- As operações de estoque atualizam o saldo da posição antes de gravar o movimento.
  select s.quantidade into saldo from erp.saldo_lote_local s
    where s.unidade_id=p_unidade and s.lote_id=lote and s.camara_id=camara for share;
  if not found then raise exception 'Posição indisponível' using errcode='PT409'; end if;
  select max(m.id) into marca from erp.movimento_estoque m
    where m.unidade_id=p_unidade and m.lote_id=lote and m.camara_id=camara;
  if atualizar then
    if marca is not distinct from anterior.referencia_movimento_id and saldo=anterior.quantidade_referencia then
      return jsonb_build_object('inventario_id',p_inventario::text,'revisao',versao::text);
    end if;
    update erp.inventario_item i set quantidade_referencia=saldo,referencia_movimento_id=marca,
      referencia_atualizada_em=clock_timestamp(),quantidade_contada=null,contado_por=null,contado_em=null
      where i.unidade_id=p_unidade and i.inventario_id=p_inventario and i.lote_id=lote and i.camara_id=camara;
    update erp.inventario i set revisao=i.revisao+1 where i.unidade_id=p_unidade and i.id=p_inventario
      returning i.revisao into versao;
    insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,antes,depois)
      values(p_unidade,ator,'inventario_atualizar_referencia','inventario',p_inventario,
        jsonb_build_object('lote_id',lote::text,'camara_id',camara::text,'referencia',anterior.quantidade_referencia::text,
          'movimento_id',anterior.referencia_movimento_id::text,'contagem',anterior.quantidade_contada::text,'revisao',esperada::text),
        jsonb_build_object('lote_id',lote::text,'camara_id',camara::text,'referencia',saldo::text,
          'movimento_id',marca::text,'contagem',null,'revisao',versao::text));
    return jsonb_build_object('inventario_id',p_inventario::text,'revisao',versao::text);
  end if;
  if marca is distinct from anterior.referencia_movimento_id or saldo<>anterior.quantidade_referencia then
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

revoke erp_stock_writer from current_user;
commit;
