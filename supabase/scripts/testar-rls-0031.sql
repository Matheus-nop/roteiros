-- NÃO COLE NO SQL EDITOR. Teste da 0031 num Postgres local, depois de
-- testar-rls-0023.sql. Espera-se só "OK".
--   o chamado nasce na fila sem técnico: o técnico não o vê; programado para
--   ele, vê e termina (edita e apaga o rascunho); o outro técnico não vê.
\set QUIET on
\pset format unaligned
\pset tuples_only on
create or replace function testar(rotulo text, sql text, esperado text) returns void language plpgsql as $$
declare deu text; n int;
begin
  begin
    execute sql;
    get diagnostics n = row_count;
    deu := case when n > 0 then 'permitido' else 'sem efeito' end;
  exception
    when insufficient_privilege then deu := 'bloqueado';
    when others then deu := 'erro: ' || sqlerrm;
  end;
  raise notice '%  % (esperado %) → %', case when deu = esperado then 'OK    ' else 'FALHOU' end, rpad(rotulo, 52), rpad(esperado, 10), deu;
end $$;

-- O PCM abre o chamado: a demanda na fila e o rascunho pendurado nela.
set role authenticated;
set request.jwt.claim.sub = 'bbbb0023-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0023-0000-0000-0000-00000000000b"}';
select testar('PCM lança a demanda do chamado na fila',
  $$insert into demandas (id, cliente_nome, tipo, equipamento_nome, status) values ('bbbb0031-0000-0000-0000-0000000000a1', 'CLIENTE DO CHAMADO', 'MANUTENÇÃO', 'BETONEIRA', 'FILA')$$, 'permitido');
select testar('PCM guarda o documento do chamado',
  $$insert into documentos_campo_rascunhos (id, tipo, dados, chamado, demanda_id, demanda_ids) values ('bbbb0031-0000-0000-0000-0000000000f1', 'MANUTENCAO_LOCAL', '{}', true, 'bbbb0031-0000-0000-0000-0000000000a1', array['bbbb0031-0000-0000-0000-0000000000a1']::uuid[])$$, 'permitido');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('o técnico, antes de programado, não vê o chamado',
  $$select 1 from documentos_campo_rascunhos where id = 'bbbb0031-0000-0000-0000-0000000000f1'$$, 'sem efeito');
reset role;

-- O PCM programa para o técnico.
update demandas set tecnico_id = 'cccc0023-0000-0000-0000-0000000000c1', data_planejada = current_date where id = 'bbbb0031-0000-0000-0000-0000000000a1';

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('programado para ele, o técnico vê o chamado',
  $$select 1 from documentos_campo_rascunhos where id = 'bbbb0031-0000-0000-0000-0000000000f1'$$, 'permitido');
select testar('o técnico completa o documento do chamado',
  $$update documentos_campo_rascunhos set dados = '{"relato":"não liga"}' where id = 'bbbb0031-0000-0000-0000-0000000000f1'$$, 'permitido');
select testar('o técnico não passa o chamado para outro técnico',
  $$update documentos_campo_rascunhos set tecnico_id = 'dddd0023-0000-0000-0000-0000000000d1' where id = 'bbbb0031-0000-0000-0000-0000000000f1'$$, 'bloqueado');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'dddd0023-0000-0000-0000-00000000000d';
set request.jwt.claims = '{"sub":"dddd0023-0000-0000-0000-00000000000d"}';
select testar('o outro técnico não vê o chamado',
  $$select 1 from documentos_campo_rascunhos where id = 'bbbb0031-0000-0000-0000-0000000000f1'$$, 'sem efeito');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('assinado, o técnico apaga o rascunho do chamado',
  $$delete from documentos_campo_rascunhos where id = 'bbbb0031-0000-0000-0000-0000000000f1'$$, 'permitido');
reset role;
delete from demandas where id = 'bbbb0031-0000-0000-0000-0000000000a1';
drop function testar(text, text, text);
