-- =====================================================================
-- Migração 0027: o documento de troca
-- (idempotente; rode no SQL Editor depois da 0026 — termina numa tabela)
-- =====================================================================
--
-- "Preciso que crie um documento de troca também, com dois campos de
--  equipamentos a preencher: o que está indo e o que está vindo."
--
-- O quinto documento de campo, no desenho do "Comprovante de Substituição de
-- Equipamentos" do Sisloc: o que o cliente devolve e o que a Nova Opção
-- manda no lugar. Os dois quadros moram no `dados` (jsonb) — `retirados` é o
-- que vem, `equipamentos` o que vai —, então a única coisa que muda no banco
-- é a lista de tipos que o documento e o rascunho aceitam.

alter table documentos_campo drop constraint if exists documentos_campo_tipo_check;
alter table documentos_campo add constraint documentos_campo_tipo_check
  check (tipo in ('DEVOLUCAO', 'MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_LOCACAO', 'TROCA'));

alter table documentos_campo_rascunhos drop constraint if exists documentos_campo_rascunhos_tipo_check;
alter table documentos_campo_rascunhos add constraint documentos_campo_rascunhos_tipo_check
  check (tipo in ('DEVOLUCAO', 'MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_LOCACAO', 'TROCA'));

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Conferência — duas linhas, as duas em `✓ ok`.
-- ---------------------------------------------------------------------
select conferencia, resultado from (
  select 1 as ordem, 'o documento aceita a troca' as conferencia,
         case when exists (select 1 from pg_constraint
                            where conrelid = 'public.documentos_campo'::regclass
                              and conname = 'documentos_campo_tipo_check'
                              and pg_get_constraintdef(oid) like '%TROCA%')
              then '✓ ok' else '!! o documento ainda recusa a troca' end as resultado
  union all
  select 2, 'o rascunho aceita a troca',
         case when exists (select 1 from pg_constraint
                            where conrelid = 'public.documentos_campo_rascunhos'::regclass
                              and conname = 'documentos_campo_rascunhos_tipo_check'
                              and pg_get_constraintdef(oid) like '%TROCA%')
              then '✓ ok' else '!! o rascunho ainda recusa a troca (rode a 0026 antes)' end
) c
order by ordem;
