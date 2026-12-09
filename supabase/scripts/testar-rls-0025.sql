-- NÃO COLE NO SQL EDITOR. Teste da 0025 num Postgres local, depois de
-- testar-rls-0023.sql (que cria os usuários). Espera-se só "OK".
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
  raise notice '%  % (esperado %) → %', case when deu = esperado then 'OK    ' else 'FALHOU' end, rpad(rotulo, 44), rpad(esperado, 10), deu;
end $$;

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('o técnico guarda a própria assinatura',
  $$insert into assinaturas_guardadas (nome, assinatura) values ('TECNICO', 'data:image/png;base64,AAA')$$, 'permitido');
select testar('o técnico guarda em nome de outro',
  $$insert into assinaturas_guardadas (usuario_id, nome, assinatura) values ('bbbb0023-0000-0000-0000-00000000000b', 'X', 'data:image/png;base64,AAA')$$, 'bloqueado');
select testar('o técnico troca a guardada por update',
  $$update assinaturas_guardadas set nome = 'Y'$$, 'bloqueado');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'bbbb0023-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0023-0000-0000-0000-00000000000b"}';
select testar('o PCM lê a assinatura do técnico',
  $$select 1 from assinaturas_guardadas where usuario_id = 'cccc0023-0000-0000-0000-00000000000c'$$, 'sem efeito');
select testar('o PCM apaga assinatura guardada',
  $$delete from assinaturas_guardadas$$, 'bloqueado');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'aaaa0023-0000-0000-0000-00000000000a';
set request.jwt.claims = '{"sub":"aaaa0023-0000-0000-0000-00000000000a"}';
select testar('SEM_ACESSO guarda assinatura',
  $$insert into assinaturas_guardadas (nome, assinatura) values ('X', 'data:image/png;base64,AAA')$$, 'bloqueado');
reset role;
drop function testar(text, text, text);
