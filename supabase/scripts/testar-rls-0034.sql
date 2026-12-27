-- NÃO COLE NO SQL EDITOR. Teste da 0034 num Postgres local, depois da 0034
-- aplicada. Espera-se só "OK".
--   os parâmetros do NOP: o PCM ajusta (em nome dele); técnico, comercial e
--   quem não tem acesso não ajustam; o ajuste não se edita nem se apaga (e o
--   dado não muda); qualquer papel lê; sem acesso e sem login, não lê.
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
    when check_violation then deu := 'recusado';
    when others then deu := 'erro: ' || sqlerrm;
  end;
  raise notice '%  % (esperado %) → %', case when deu = esperado then 'OK    ' else 'FALHOU' end, rpad(rotulo, 56), rpad(esperado, 10), deu;
end $$;

insert into auth.users (id, email) values
  ('aaaa0034-0000-0000-0000-00000000000a', 'semacesso0034@teste'),
  ('bbbb0034-0000-0000-0000-00000000000b', 'pcm0034@teste'),
  ('cccc0034-0000-0000-0000-00000000000c', 'tecnico0034@teste'),
  ('eeee0034-0000-0000-0000-00000000000e', 'comercial0034@teste')
on conflict (id) do nothing;
insert into tecnicos (id, nome) values ('cccc0034-0000-0000-0000-0000000000c1', 'TECNICO 0034') on conflict (id) do nothing;
insert into perfis (id, nome, papel, tecnico_id) values
  ('aaaa0034-0000-0000-0000-00000000000a', 'Sem acesso', 'SEM_ACESSO', null),
  ('bbbb0034-0000-0000-0000-00000000000b', 'PCM',        'PCM',        null),
  ('cccc0034-0000-0000-0000-00000000000c', 'Técnico',    'TECNICO',    'cccc0034-0000-0000-0000-0000000000c1'),
  ('eeee0034-0000-0000-0000-00000000000e', 'Comercial',  'COMERCIAL',  null)
-- O gatilho do cadastro já criou o perfil ao nascer o usuário (com outro
-- papel): aqui ele é trocado pelo do teste.
on conflict (id) do update set papel = excluded.papel, tecnico_id = excluded.tecnico_id;

-- O PCM ajusta.
set role authenticated;
set request.jwt.claim.sub = 'bbbb0034-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0034-0000-0000-0000-00000000000b"}';
select testar('o PCM grava o ajuste do NOP',
  $$insert into nop_parametros (parametros) values ('{"almocoMin": 45, "teste0034": true}')$$, 'permitido');
select testar('o PCM não grava em nome de outra pessoa',
  $$insert into nop_parametros (parametros, criado_por) values ('{"teste0034": true}', 'cccc0034-0000-0000-0000-00000000000c')$$, 'bloqueado');
select testar('o que não é objeto não entra',
  $$insert into nop_parametros (parametros) values ('[1,2]')$$, 'recusado');
select testar('o ajuste não se edita',
  $$update nop_parametros set parametros = '{"almocoMin": 0}' where parametros ? 'teste0034'$$, 'bloqueado');
select testar('o ajuste não se apaga',
  $$delete from nop_parametros where parametros ? 'teste0034'$$, 'bloqueado');
reset role;
select testar('(conferência) o ajuste continua como entrou',
  $$select 1 from nop_parametros where parametros ? 'teste0034' and (parametros->>'almocoMin')::int = 45$$, 'permitido');

-- O técnico lê, não ajusta.
set role authenticated;
set request.jwt.claim.sub = 'cccc0034-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0034-0000-0000-0000-00000000000c"}';
select testar('o técnico lê os parâmetros',
  $$select 1 from nop_parametros where parametros ? 'teste0034'$$, 'permitido');
select testar('o técnico não ajusta',
  $$insert into nop_parametros (parametros) values ('{"teste0034": true}')$$, 'bloqueado');
reset role;

-- O comercial também não ajusta.
set role authenticated;
set request.jwt.claim.sub = 'eeee0034-0000-0000-0000-00000000000e';
set request.jwt.claims = '{"sub":"eeee0034-0000-0000-0000-00000000000e"}';
select testar('o comercial não ajusta',
  $$insert into nop_parametros (parametros) values ('{"teste0034": true}')$$, 'bloqueado');
reset role;

-- Sem acesso: não lê.
set role authenticated;
set request.jwt.claim.sub = 'aaaa0034-0000-0000-0000-00000000000a';
set request.jwt.claims = '{"sub":"aaaa0034-0000-0000-0000-00000000000a"}';
select testar('quem não tem acesso não lê',
  $$select 1 from nop_parametros$$, 'sem efeito');
reset role;

set role anon;
select testar('sem login, a tabela não abre',
  $$select 1 from nop_parametros$$, 'bloqueado');
reset role;

-- limpeza
delete from nop_parametros where parametros ? 'teste0034';
drop function testar(text, text, text);
