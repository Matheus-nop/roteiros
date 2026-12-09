-- =====================================================================
-- Migração 0029: entrada para manutenção e entrega após manutenção
-- (idempotente; rode no SQL Editor depois da 0028 — termina numa tabela)
-- =====================================================================
--
-- "Preciso do tipo: entrada para manutenção na empresa" e "entrega após
-- manutenção".
--
-- Mais dois documentos de campo: o equipamento que CHEGA à Nova Opção para o
-- conserto (ENTRADA_MANUTENCAO) e o que VOLTA consertado ao cliente
-- (ENTREGA_POS_MANUTENCAO). O miolo é o mesmo jsonb dos outros; só muda a
-- lista de tipos que o documento e o rascunho aceitam.

alter table documentos_campo drop constraint if exists documentos_campo_tipo_check;
alter table documentos_campo add constraint documentos_campo_tipo_check
  check (tipo in ('DEVOLUCAO', 'MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_LOCACAO', 'TROCA',
                  'ENTRADA_MANUTENCAO', 'ENTREGA_POS_MANUTENCAO'));

alter table documentos_campo_rascunhos drop constraint if exists documentos_campo_rascunhos_tipo_check;
alter table documentos_campo_rascunhos add constraint documentos_campo_rascunhos_tipo_check
  check (tipo in ('DEVOLUCAO', 'MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_LOCACAO', 'TROCA',
                  'ENTRADA_MANUTENCAO', 'ENTREGA_POS_MANUTENCAO'));

notify pgrst, 'reload schema';

-- Conferência — duas linhas, as duas em `✓ ok`.
select conferencia, resultado from (
  select 1 as ordem, 'o documento aceita os dois tipos novos' as conferencia,
         case when exists (select 1 from pg_constraint
                            where conrelid = 'public.documentos_campo'::regclass
                              and conname = 'documentos_campo_tipo_check'
                              and pg_get_constraintdef(oid) like '%ENTRADA_MANUTENCAO%'
                              and pg_get_constraintdef(oid) like '%ENTREGA_POS_MANUTENCAO%')
              then '✓ ok' else '!! o documento ainda recusa os tipos novos' end as resultado
  union all
  select 2, 'o rascunho aceita os dois tipos novos',
         case when exists (select 1 from pg_constraint
                            where conrelid = 'public.documentos_campo_rascunhos'::regclass
                              and conname = 'documentos_campo_rascunhos_tipo_check'
                              and pg_get_constraintdef(oid) like '%ENTREGA_POS_MANUTENCAO%')
              then '✓ ok' else '!! o rascunho ainda recusa os tipos novos' end
) c
order by ordem;
