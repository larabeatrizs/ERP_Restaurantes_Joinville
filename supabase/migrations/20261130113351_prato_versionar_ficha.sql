begin;

create or replace function erp_private.prato_primeira_ficha(p_unidade bigint,p_acao text,p_dados jsonb)
returns jsonb language plpgsql volatile security invoker set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  perfil text;
  resposta jsonb;
  prato bigint;
  versao bigint;
  numero integer;
  numero_esperado bigint;
  ficha_anterior jsonb;
  chave uuid;
  hash_pedido bytea;
  anterior bytea;
  rendimento integer;
  item jsonb;
  itens jsonb;
  insumo bigint;
  quantidade numeric;
  fator numeric;
  indireto boolean;
begin
  if p_acao is null or p_acao not in ('ler','criar','versionar') then raise exception 'Ação inválida' using errcode='PT422'; end if;
  if p_acao in ('criar','versionar') and current_setting('transaction_isolation')<>'read committed' then
    raise exception 'A gravação exige READ COMMITTED' using errcode='25000';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  if not erp_private.estoque_vinculado(p_unidade) then raise exception 'Unidade indisponível' using errcode='PT404'; end if;
  ator := erp_private.ator_autenticado();
  select p.codigo into perfil from erp.usuario u join erp.perfil p on p.id=u.perfil_id where u.id=ator;
  if perfil is null or perfil not in ('ADMIN','GESTOR_CENTRAL','GESTOR_UNIDADE','NUTRICIONISTA','ESTOQUISTA','COZINHA','AUDITOR')
    or (p_acao in ('criar','versionar') and perfil<>'NUTRICIONISTA') then
    raise exception 'Ação não permitida' using errcode='PT403';
  end if;

  if p_acao='ler' then
    perform erp_private.estoque_objeto(p_dados,array['id'],array['numero']);
    resposta := erp_private.prato_ficha_json(erp_private.estoque_id(p_dados->'id'),
      case when p_dados ? 'numero' then erp_private.estoque_id(p_dados->'numero') end);
    if resposta is null then raise exception 'Ficha técnica indisponível' using errcode='PT404'; end if;
    return resposta;
  end if;

  if p_acao='criar' then
    perform erp_private.estoque_objeto(p_dados,array['descricao','tipo_prato','rendimento_porcoes','itens','chave'],
      array['peso_porcao_g','unidade_porcao','porcoes_por_unidade_compra','modo_preparo','kcal_porcao']);
  else
    perform erp_private.estoque_objeto(p_dados,array['id','numero','rendimento_porcoes','itens','chave'],
      array['peso_porcao_g','unidade_porcao','porcoes_por_unidade_compra','modo_preparo','kcal_porcao']);
    numero_esperado := erp_private.estoque_id(p_dados->'numero');
    if numero_esperado>=2147483647 then raise exception 'Número de versão inválido' using errcode='PT422'; end if;
  end if;
  if jsonb_typeof(p_dados->'chave') is distinct from 'string'
    or p_dados->>'chave' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or jsonb_typeof(p_dados->'rendimento_porcoes') is distinct from 'number'
    or p_dados->>'rendimento_porcoes' !~ '^[1-9][0-9]{0,9}$'
    or jsonb_typeof(p_dados->'itens') is distinct from 'array' then
    raise exception 'Dados de ficha inválidos' using errcode='PT422';
  end if;
  if jsonb_array_length(p_dados->'itens') not between 1 and 100 or (p_dados->>'rendimento_porcoes')::numeric>2147483647 then
    raise exception 'Informe o rendimento e de 1 a 100 insumos' using errcode='PT422';
  end if;
  rendimento := (p_dados->>'rendimento_porcoes')::integer;
  chave := (p_dados->>'chave')::uuid;
  select jsonb_agg(value order by value->>'produto_id') into itens from jsonb_array_elements(p_dados->'itens');
  hash_pedido := sha256(convert_to(((p_dados-array['chave','itens'])||jsonb_build_object('itens',itens))::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended('erp.prato.criar:'||ator::text||':'||chave::text,0));
  select v.prato_id,v.hash_criacao,v.numero into prato,anterior,numero from erp.prato_versao v
    where v.criado_por=ator and v.chave_criacao=chave;
  if found then
    if anterior<>hash_pedido then raise exception 'Chave reutilizada com outros dados' using errcode='PT409'; end if;
    return erp_private.prato_ficha_json(prato,numero);
  end if;

  if p_acao='criar' then
    insert into erp.prato(descricao,tipo_prato)
      values(erp_private.estoque_texto(p_dados->'descricao',1,200),erp_private.estoque_texto(p_dados->'tipo_prato',1,30))
      returning id into prato;
    numero := 1;
  else
    prato := erp_private.estoque_id(p_dados->'id');
    perform pg_advisory_xact_lock(hashtextextended('erp.prato.versoes:'||prato::text,0));
    select max(v.numero) into numero from erp.prato_versao v where v.prato_id=prato;
    if numero is null then raise exception 'Ficha técnica indisponível' using errcode='PT404'; end if;
    if numero<>numero_esperado then raise exception 'Ficha técnica desatualizada' using errcode='PT412'; end if;
    ficha_anterior := erp_private.prato_ficha_json(prato,numero);
    numero := numero+1;
  end if;
  insert into erp.prato_versao(prato_id,numero,rendimento_porcoes,peso_porcao_g,unidade_porcao,
    porcoes_por_unidade_compra,modo_preparo,kcal_porcao,criado_por,chave_criacao,hash_criacao)
    values(prato,numero,rendimento,
      case when p_dados ? 'peso_porcao_g' then erp_private.estoque_decimal(p_dados->'peso_porcao_g') end,
      case when p_dados ? 'unidade_porcao' then erp_private.estoque_texto(p_dados->'unidade_porcao',1,100) end,
      case when p_dados ? 'porcoes_por_unidade_compra' then erp_private.estoque_decimal(p_dados->'porcoes_por_unidade_compra') end,
      case when p_dados ? 'modo_preparo' then erp_private.estoque_texto(p_dados->'modo_preparo',1,10000) end,
      case when p_dados ? 'kcal_porcao' then erp_private.estoque_decimal(p_dados->'kcal_porcao') end,
      ator,chave,hash_pedido) returning id into versao;

  for item in select value from jsonb_array_elements(itens) loop
    perform erp_private.estoque_objeto(item,array['produto_id','quantidade_receita','custo_indireto'],array['fator_correcao','observacao']);
    if jsonb_typeof(item->'custo_indireto') is distinct from 'boolean' then
      raise exception 'Classificação do insumo inválida' using errcode='PT422';
    end if;
    insumo := erp_private.estoque_id(item->'produto_id');
    quantidade := erp_private.estoque_decimal(item->'quantidade_receita');
    indireto := (item->>'custo_indireto')::boolean;
    if item ? 'fator_correcao' then
      fator := erp_private.estoque_decimal(item->'fator_correcao');
    else
      select p.fator_correcao into fator from erp.produto p where p.id=insumo;
      if not found then raise exception 'Insumo indisponível' using errcode='PT422'; end if;
    end if;
    insert into erp.prato_item(prato_versao_id,produto_id,quantidade_receita,fator_correcao,custo_indireto,observacao)
      values(versao,insumo,quantidade,fator,indireto,
        case when item ? 'observacao' then erp_private.estoque_texto(item->'observacao',1,2000) end);
  end loop;

  resposta := erp_private.prato_ficha_json(prato,numero);
  insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,antes,depois)
    values(p_unidade,ator,case p_acao when 'criar' then 'prato_criar' else 'prato_versionar' end,
      'prato',prato,ficha_anterior,resposta);
  return resposta;
end;
$$;

commit;
