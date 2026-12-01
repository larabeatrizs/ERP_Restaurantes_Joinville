begin;

set local lock_timeout = '5s';
grant erp_stock_writer to current_user with inherit true;
alter table erp_private.produto_importado add column unidade_id bigint references erp.unidade(id);
alter table erp_private.produto_importado drop constraint produto_importado_chave_key;

-- Separe as referências pela aba e preserve a ordem original de cada grupo.
create temporary table importados_por_aba on commit drop as
with grupos as (
  select i.id, u.id as unidade_id, jsonb_agg(o.origem order by o.posicao) as origens
  from erp_private.produto_importado i
  cross join lateral jsonb_array_elements(i.origens) with ordinality o(origem,posicao)
  left join erp.unidade u on u.codigo = case o.origem->>'aba'
    when 'RP1' then 'RP-BUCAREIN'
    when 'RP2' then 'RP-ADHEMAR-GARCIA'
  end
  group by i.id,u.id
)
select g.*, row_number() over (partition by id order by unidade_id nulls first) as posicao from grupos g;

insert into erp_private.produto_importado(unidade_id,chave,descricao,origens,criado_por,criado_em)
select o.unidade_id,i.chave,i.descricao,o.origens,i.criado_por,i.criado_em
from erp_private.produto_importado i join pg_temp.importados_por_aba o on o.id=i.id
where (i.estado='PENDENTE' and o.posicao>1)
  or (i.estado='CONCLUIDO' and o.unidade_id is not null and o.unidade_id<>i.concluido_unidade);

-- Uma origem sem unidade comprovada permanece fora das listas operacionais.
update erp_private.produto_importado i set unidade_id=o.unidade_id, origens=o.origens
from pg_temp.importados_por_aba o where o.id=i.id and i.estado='PENDENTE' and o.posicao=1;
update erp_private.produto_importado set unidade_id=concluido_unidade where estado='CONCLUIDO';

alter table erp_private.produto_importado
  add unique nulls not distinct (unidade_id,chave),
  add check (estado<>'CONCLUIDO' or unidade_id is not distinct from concluido_unidade),
  add foreign key (unidade_id,produto_id) references erp.produto(unidade_id,id) on delete set null (produto_id);

drop index erp_private.produto_importado_pendentes_idx;
create index produto_importado_pendentes_idx on erp_private.produto_importado(unidade_id,chave,id)
  where estado='PENDENTE' and unidade_id is not null;

alter policy importado_leitura on erp_private.produto_importado
  using (unidade_id is not null and erp_private.estoque_vinculado(unidade_id));
alter policy importado_concluir on erp_private.produto_importado
  using (unidade_id is not null and erp_private.estoque_vinculado(unidade_id))
  with check (unidade_id is not null and erp_private.estoque_vinculado(unidade_id));

do $patch$
declare
  fonte text := pg_get_functiondef('erp_private.produto_importado_operacao(bigint,text,jsonb)'::regprocedure);
  ponto constant text := $sql$where estado='PENDENTE' and position$sql$;
begin
  if length(fonte) - length(replace(fonte,ponto,'')) <> 2 * length(ponto)
    or strpos(fonte,'where id=alvo for update') = 0 then
    raise exception 'Contrato incompatível na prévia de importação';
  end if;
  fonte := replace(fonte,ponto,$sql$where unidade_id=p_unidade and estado='PENDENTE' and position$sql$);
  execute replace(fonte,'where id=alvo','where unidade_id=p_unidade and id=alvo');
end;
$patch$;

revoke erp_stock_writer from current_user;
commit;
