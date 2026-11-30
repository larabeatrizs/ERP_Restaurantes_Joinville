begin;

set local lock_timeout = '5s';
grant erp_stock_writer to current_user with inherit true;

alter table erp.fornecedor add column unidade_id bigint references erp.unidade(id);

-- As referências de recebimento e o cadastro original são a evidência de origem.
with origem as (
  select fornecedor_id as id, unidade_id from erp.entrada
  union
  select entidade_id, unidade_id from erp.auditoria_estoque
  where entidade = 'fornecedor' and acao = 'fornecedor_criar'
), atribuicao as (
  select id, min(unidade_id) as unidade_id from origem group by id having count(*) = 1
)
update erp.fornecedor f set unidade_id = a.unidade_id from atribuicao a where f.id = a.id;

do $validacao$
begin
  if exists (select 1 from erp.fornecedor where unidade_id is null) then
    raise exception 'Há fornecedores sem unidade de origem inequívoca';
  end if;
end;
$validacao$;

alter table erp.fornecedor
  alter column unidade_id set not null,
  drop constraint fornecedor_razao_social_normalizada_key,
  drop constraint fornecedor_cnpj_cpf_key,
  add unique (unidade_id, id),
  add unique (unidade_id, razao_social_normalizada),
  add unique (unidade_id, cnpj_cpf);

-- Preserve a unicidade da NF entre unidades mesmo com dois cadastros do fornecedor.
alter table erp.entrada add column fornecedor_documento_nf text;
-- A tabela fica bloqueada pelo ALTER TABLE durante o preenchimento da nova coluna.
alter table erp.entrada disable trigger entrada_imutavel;
update erp.entrada e set fornecedor_documento_nf = f.cnpj_cpf
from erp.fornecedor f where f.id = e.fornecedor_id;
alter table erp.entrada enable trigger entrada_imutavel;
alter table erp.entrada
  alter column fornecedor_documento_nf set not null,
  add unique (fornecedor_documento_nf, numero_nf_normalizado),
  add foreign key (unidade_id, fornecedor_id) references erp.fornecedor(unidade_id, id);

drop policy estoque_global on erp.fornecedor;
create policy fornecedor_unidade on erp.fornecedor for all to erp_stock_writer
  using (erp_private.estoque_vinculado(unidade_id))
  with check (erp_private.estoque_vinculado(unidade_id));

do $patch$
declare
  fonte text;
  atualizada text;
begin
  fonte := pg_get_functiondef('erp_private.fornecedor_operacao(bigint,text,jsonb)'::regprocedure);
  atualizada := replace(fonte, 'where c.status=filtro', 'where c.unidade_id=p_unidade and c.status=filtro');
  atualizada := replace(atualizada, 'where c.id=v_id', 'where c.unidade_id=p_unidade and c.id=v_id');
  atualizada := replace(atualizada, 'fornecedor as c(razao_social', 'fornecedor as c(unidade_id,razao_social');
  atualizada := replace(atualizada, 'values(v_razao,v_documento', 'values(p_unidade,v_razao,v_documento');
  if atualizada = fonte then raise exception 'Contrato da operação de fornecedor incompatível'; end if;
  execute atualizada;

  fonte := pg_get_functiondef('erp_private.estoque_operacao(bigint,text,jsonb)'::regprocedure);
  atualizada := replace(fonte, $sql$from erp.fornecedor f where f.status='ATIVO'$sql$,
    $sql$from erp.fornecedor f where f.unidade_id=p_unidade and f.status='ATIVO'$sql$);
  atualizada := replace(atualizada, 'from erp.fornecedor f where f.id=', 'from erp.fornecedor f where f.unidade_id=p_unidade and f.id=');
  atualizada := replace(atualizada, 'entrada(unidade_id,data_entrada,fornecedor_id,numero_nf,',
    'entrada(unidade_id,data_entrada,fornecedor_id,fornecedor_documento_nf,numero_nf,');
  atualizada := replace(atualizada, $sql$values(p_unidade,erp_private.estoque_data(p_dados->'data_entrada'),id,erp_private.estoque_texto(p_dados->'numero_nf'$sql$,
    $sql$values(p_unidade,erp_private.estoque_data(p_dados->'data_entrada'),id,(select f.cnpj_cpf from erp.fornecedor f where f.unidade_id=p_unidade and f.id=id),erp_private.estoque_texto(p_dados->'numero_nf'$sql$);
  if atualizada = fonte then raise exception 'Contrato da operação de estoque incompatível'; end if;
  execute atualizada;
end;
$patch$;

revoke erp_stock_writer from current_user;
commit;
