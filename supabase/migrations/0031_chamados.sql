-- =====================================================================
-- Migração 0031: os chamados — o pedido do escritório que vira roteiro
-- (idempotente; rode no SQL Editor depois da 0030 — termina numa tabela)
-- =====================================================================
--
-- "Queria criar uma seção dentro de Documentos, no computador, para chamados
--  de manutenção — ou locação etc. — para incluir no roteiro dos técnicos.
--  Vai ficar em branco até ser programado no roteiro do técnico."
--
-- O CHAMADO é o que o escritório pede: cliente, tipo, equipamentos, o que
-- fazer. Ao abrir, ele vira (1) demandas na FILA do Roteiros — uma por
-- equipamento, sem técnico e sem data, como qualquer lançamento — e (2) o
-- documento já preenchido, como RASCUNHO pendurado nessas demandas. O PCM
-- programa no Planejamento como sempre; quando a demanda cai no roteiro de
-- um técnico, ele abre o card e o documento já está pronto para colher as
-- assinaturas.
--
-- No banco são duas coisas pequenas:
--   * o rascunho ganha `chamado` (é um chamado, não um formulário pela
--     metade) e `demanda_ids` (todas as demandas que ele abriu);
--   * o técnico passa a ver e terminar o rascunho cujas demandas foram
--     programadas para ELE — antes disso, o chamado fica só no escritório.

alter table documentos_campo_rascunhos add column if not exists chamado boolean not null default false;
alter table documentos_campo_rascunhos add column if not exists demanda_ids uuid[] not null default '{}';

drop policy if exists documentos_campo_rascunhos_todos on documentos_campo_rascunhos;
create policy documentos_campo_rascunhos_todos on documentos_campo_rascunhos for all to authenticated
  using (
    case when (select papel_atual()) = 'TECNICO'
         then criado_por = (select auth.uid())
           or tecnico_id is not distinct from (select tecnico_atual())
           -- o chamado programado para ele (a subconsulta passa pela RLS das demandas)
           or exists (select 1 from demandas dm
                       where (dm.id = demanda_id or dm.id = any (demanda_ids))
                         and dm.tecnico_id = (select tecnico_atual()))
         else (select papel_atual()) is not null
    end
  )
  with check (
    case when papel_atual() = 'TECNICO'
         then (criado_por = auth.uid()
               or tecnico_id is not distinct from tecnico_atual()
               or exists (select 1 from demandas dm
                           where (dm.id = demanda_id or dm.id = any (demanda_ids))
                             and dm.tecnico_id = tecnico_atual()))
              and (tecnico_id is null or tecnico_id = tecnico_atual())
         else papel_atual() is not null
    end
  );

create index if not exists documentos_campo_rascunhos_chamados
  on documentos_campo_rascunhos (atualizado_em desc) where chamado;

notify pgrst, 'reload schema';

-- Conferência — duas linhas, as duas em `✓ ok`.
select conferencia, resultado from (
  select 1 as ordem, 'o rascunho sabe que é chamado e quais demandas abriu' as conferencia,
         case when (select count(*) from information_schema.columns where table_schema = 'public'
                     and table_name = 'documentos_campo_rascunhos' and column_name in ('chamado', 'demanda_ids')) = 2
              then '✓ ok' else '!! faltou uma coluna' end as resultado
  union all
  select 2, 'o técnico vê o chamado programado para ele',
         case when exists (select 1 from pg_policies where schemaname = 'public'
                            and tablename = 'documentos_campo_rascunhos' and qual like '%demanda_ids%')
              then '✓ ok' else '!! a policy não olha as demandas do chamado' end
) c
order by ordem;
