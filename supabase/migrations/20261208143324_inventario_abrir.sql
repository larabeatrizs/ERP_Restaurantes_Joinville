begin;

alter table erp.inventario add column chave_abertura uuid;
create unique index inventario_reenvio_idx on erp.inventario(unidade_id,aberto_por,chave_abertura) where chave_abertura is not null;
alter table erp.inventario_item add column referencia_movimento_id bigint;

grant select,insert on erp.inventario to erp_stock_writer;
grant insert on erp.inventario_item to erp_stock_writer;
grant usage on sequence erp.inventario_id_seq to erp_stock_writer;
create policy inventario_leitura_escritor on erp.inventario for select to erp_stock_writer
  using (erp_private.estoque_vinculado(unidade_id) and aberto_por=erp_private.ator_autenticado());
create policy inventario_abertura_escritor on erp.inventario for insert to erp_stock_writer
  with check (erp_private.estoque_vinculado(unidade_id) and aberto_por=erp_private.ator_autenticado());
create policy inventario_item_abertura_escritor on erp.inventario_item for insert to erp_stock_writer
  with check (exists (select 1 from erp.inventario i where i.unidade_id=inventario_item.unidade_id and i.id=inventario_item.inventario_id));

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;

create function erp_private.inventario_abrir(p_unidade bigint,p_chave uuid,p_dados jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  corte date;
  escopo jsonb;
  tipo text;
  categoria bigint;
  camara bigint;
  cega boolean;
  atual erp.inventario;
  novo_id bigint;
  instante timestamptz;
  total bigint;
begin
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception 'A gravação exige READ COMMITTED' using errcode='25000';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  if not erp_private.estoque_vinculado(p_unidade) then raise exception 'Unidade indisponível' using errcode='PT404'; end if;
  ator := erp_private.ator_autenticado();
  if not exists (select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id where u.id=ator and p.codigo='GESTOR_UNIDADE') then
    raise exception 'A abertura exige gestor da unidade' using errcode='PT403';
  end if;
  perform erp_private.estoque_objeto(p_dados,array['data_corte','escopo','contagem_cega']);
  corte := erp_private.estoque_data(p_dados->'data_corte');
  if p_chave is null or jsonb_typeof(p_dados->'contagem_cega') is distinct from 'boolean' then
    raise exception 'Dados de abertura inválidos' using errcode='PT422';
  end if;
  cega := (p_dados->>'contagem_cega')::boolean;
  escopo := p_dados->'escopo';
  tipo := escopo->>'tipo';
  case tipo
    when 'GERAL' then perform erp_private.estoque_objeto(escopo,array['tipo']);
    when 'CATEGORIA' then
      perform erp_private.estoque_objeto(escopo,array['tipo','categoria_id']);
      categoria := erp_private.estoque_id(escopo->'categoria_id');
    when 'CAMARA' then
      perform erp_private.estoque_objeto(escopo,array['tipo','camara_id']);
      camara := erp_private.estoque_id(escopo->'camara_id');
    else raise exception 'Escopo inválido' using errcode='PT422';
  end case;

  perform pg_advisory_xact_lock(hashtextextended('erp.inventario.abertura:'||p_unidade::text||':'||ator::text||':'||p_chave::text,0));
  select i.* into atual from erp.inventario i where i.unidade_id=p_unidade and i.aberto_por=ator and i.chave_abertura=p_chave;
  if found then
    if atual.data_corte<>corte or atual.escopo<>tipo or atual.contagem_cega<>cega
      or atual.categoria_id is distinct from categoria or atual.camara_id is distinct from camara then
      raise exception 'Chave de abertura reutilizada' using errcode='PT409';
    end if;
    return jsonb_build_object('inventario_id',atual.id::text);
  end if;

  instante := clock_timestamp();
  if corte<>(instante at time zone 'America/Sao_Paulo')::date then
    raise exception 'O corte deve ser no dia da abertura' using errcode='PT422';
  end if;
  if (categoria is not null and not exists (select 1 from erp.categoria c where c.id=categoria and c.status='ATIVO'))
    or (camara is not null and not exists (select 1 from erp.camara c where c.unidade_id=p_unidade and c.id=camara and c.status='ATIVO')) then
    raise exception 'Escopo indisponível na unidade' using errcode='PT422';
  end if;

  insert into erp.inventario(unidade_id,data_corte,escopo,categoria_id,camara_id,contagem_cega,aberto_por,aberto_em,referencia_em,chave_abertura)
    values(p_unidade,corte,tipo,categoria,camara,cega,ator,instante,instante,p_chave)
    returning id into novo_id;

  -- A leitura de saldo e do livro usa o mesmo snapshot MVCC na instrução.
  insert into erp.inventario_item(unidade_id,inventario_id,lote_id,camara_id,quantidade_referencia,valor_unitario_referencia,referencia_movimento_id)
    select s.unidade_id,novo_id,s.lote_id,s.camara_id,s.quantidade,l.valor_unitario,
      (select max(m.id) from erp.movimento_estoque m where m.unidade_id=s.unidade_id and m.lote_id=s.lote_id and m.camara_id=s.camara_id)
    from erp.saldo_lote_local s
    join erp.lote l on l.unidade_id=s.unidade_id and l.id=s.lote_id
    join erp.produto p on p.id=l.produto_id
    where s.unidade_id=p_unidade and (categoria is null or p.categoria_id=categoria)
      and (camara is null or s.camara_id=camara);
  get diagnostics total = row_count;
  insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,depois)
    values(p_unidade,ator,'inventario_abrir','inventario',novo_id,
      jsonb_build_object('data_corte',corte,'escopo',escopo,'contagem_cega',cega,'itens',total));
  return jsonb_build_object('inventario_id',novo_id::text);
end;
$$;

alter function erp_private.inventario_abrir(bigint,uuid,jsonb) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.inventario_abrir(bigint,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_private.inventario_abrir(bigint,uuid,jsonb) to authenticated;

create function erp.inventario_abrir(p_unidade bigint,p_chave uuid,p_dados jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.inventario_abrir(p_unidade,p_chave,p_dados)
$$;
revoke all on function erp.inventario_abrir(bigint,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp.inventario_abrir(bigint,uuid,jsonb) to authenticated;
revoke erp_stock_writer from current_user;

commit;
