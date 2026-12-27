-- =====================================================================
-- Migração 0034: o NOP — os parâmetros do avaliador de roteiros
-- (idempotente; rode no SQL Editor depois da 0033 — termina numa tabela)
-- =====================================================================
--
-- "Como poderia ter um avaliador de roteiros em tempo real na montagem do
--  roteiro… considerando o horário de trabalho de 7:00 às 16:30, indicar se o
--  roteiro está coerente ou não e indicar sugestões, como se fosse um agente."
--
-- O NOP (o mascote) simula o dia de cada técnico no Pré-roteiro: sai da base
-- em Nova Iguaçu, anda, atende, almoça, volta. A conta mora no app
-- (`src/lib/nop.ts`); aqui fica só o que ela usa e que o PCM ajusta na tela:
-- o horário (início, fim, almoço), o tempo por parada, por equipamento de
-- cada tipo e o de deslocamento. Sem nada gravado, vale o padrão combinado
-- (7:00–16:30, 1h de almoço, manutenção 15 min por equipamento, troca 30…).
--
-- É registro, como o resto da casa: cada ajuste é uma linha nova, a última
-- vale, e dá para ver quem mudou o quê e quando. Ajusta quem planeja
-- (ADMIN e PCM); qualquer papel lê, porque a tela de quem monta o roteiro
-- mostra o mesmo número que a de quem acompanha.

create table if not exists nop_parametros (
  id          bigserial primary key,
  parametros  jsonb not null check (jsonb_typeof(parametros) = 'object'),
  criado_por  uuid not null default auth.uid() references auth.users (id),
  criado_em   timestamptz not null default now()
);

alter table nop_parametros enable row level security;

drop policy if exists nop_parametros_select on nop_parametros;
create policy nop_parametros_select on nop_parametros for select to authenticated
  using ((select papel_atual()) is not null);

drop policy if exists nop_parametros_insert on nop_parametros;
create policy nop_parametros_insert on nop_parametros for insert to authenticated
  with check (criado_por = auth.uid() and papel_atual() in ('ADMIN', 'PCM'));

-- Sem update nem delete: o ajuste errado se corrige com outro ajuste.
revoke all on nop_parametros from anon;
grant select, insert on nop_parametros to authenticated;
grant usage on sequence nop_parametros_id_seq to authenticated;

notify pgrst, 'reload schema';

-- Conferência — duas linhas, as duas em `✓ ok`.
select conferencia, resultado from (
  select 1 as ordem, 'os parâmetros do NOP têm tabela, com RLS' as conferencia,
         case when exists (select 1 from pg_class where relname = 'nop_parametros' and relrowsecurity)
              then '✓ ok' else '!! falta a tabela ou a RLS' end as resultado
  union all
  select 2, 'ajuste é registro: sem update nem delete',
         case when not exists (select 1 from pg_policies where tablename = 'nop_parametros' and cmd in ('UPDATE', 'DELETE', 'ALL'))
              then '✓ ok' else '!! sobrou policy de mudar' end
) c
order by ordem;
