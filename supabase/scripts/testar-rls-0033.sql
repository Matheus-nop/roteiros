-- NÃO COLE NO SQL EDITOR. Teste da 0033 num Postgres local, depois da 0033
-- aplicada. Espera-se só "OK".
--   excluir é registro: o escritório exclui qualquer um; o técnico, o dele
--   sem assinatura do cliente, e não o do outro; a exclusão não se edita nem
--   se apaga; o excluído não se assina (na tela nem pelo link); desfazer volta.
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
  ('bbbb0023-0000-0000-0000-00000000000b', 'pcm0023@teste'),
  ('cccc0023-0000-0000-0000-00000000000c', 'tecnico0023@teste'),
  ('dddd0023-0000-0000-0000-00000000000d', 'outrotec0023@teste')
on conflict (id) do nothing;
insert into tecnicos (id, nome) values
  ('cccc0023-0000-0000-0000-0000000000c1', 'TECNICO 0023'),
  ('dddd0023-0000-0000-0000-0000000000d1', 'OUTRO TECNICO 0023')
on conflict (id) do nothing;
insert into perfis (id, nome, papel, tecnico_id) values
  ('bbbb0023-0000-0000-0000-00000000000b', 'PCM',     'PCM',     null),
  ('cccc0023-0000-0000-0000-00000000000c', 'Técnico', 'TECNICO', 'cccc0023-0000-0000-0000-0000000000c1'),
  ('dddd0023-0000-0000-0000-00000000000d', 'Outro',   'TECNICO', 'dddd0023-0000-0000-0000-0000000000d1')
on conflict (id) do nothing;

-- Três documentos, gravados por fora da RLS: um do técnico sem assinatura do
-- cliente, um do técnico assinado e um do outro técnico.
insert into documentos_campo (id, tipo, tecnico_id, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, criado_por) values
  ('bbbb0033-0000-0000-0000-0000000000d1', 'DEVOLUCAO', 'cccc0023-0000-0000-0000-0000000000c1', '{}', 'TEC', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-00000000000c'),
  ('bbbb0033-0000-0000-0000-0000000000d2', 'DEVOLUCAO', 'cccc0023-0000-0000-0000-0000000000c1', '{}', 'TEC', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-00000000000c'),
  ('bbbb0033-0000-0000-0000-0000000000d3', 'DEVOLUCAO', 'dddd0023-0000-0000-0000-0000000000d1', '{}', 'OUTRO', 'data:image/png;base64,AAA', now(), 'dddd0023-0000-0000-0000-00000000000d');
insert into documentos_campo_assinaturas (documento_id, nome, assinatura, assinou_em, via)
values ('bbbb0033-0000-0000-0000-0000000000d2', 'CLIENTE', 'data:image/png;base64,BBB', now(), 'tela');

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('o técnico exclui o dele, sem assinatura do cliente',
  $$insert into documentos_campo_exclusoes (documento_id, motivo) values ('bbbb0033-0000-0000-0000-0000000000d1', 'aberto no cliente errado')$$, 'permitido');
select testar('o técnico não exclui o dele já assinado pelo cliente',
  $$insert into documentos_campo_exclusoes (documento_id, motivo) values ('bbbb0033-0000-0000-0000-0000000000d2', 'engano')$$, 'bloqueado');
select testar('o técnico não exclui o do outro',
  $$insert into documentos_campo_exclusoes (documento_id, motivo) values ('bbbb0033-0000-0000-0000-0000000000d3', 'engano')$$, 'bloqueado');
select testar('não exclui em nome de outra pessoa',
  $$insert into documentos_campo_exclusoes (documento_id, motivo, excluido_por) values ('bbbb0033-0000-0000-0000-0000000000d1', 'engano', 'bbbb0023-0000-0000-0000-00000000000b')$$, 'bloqueado');
select testar('sem motivo não exclui',
  $$insert into documentos_campo_exclusoes (documento_id, motivo) values ('bbbb0033-0000-0000-0000-0000000000d1', '  ')$$, 'recusado');
select testar('a exclusão não se edita',
  $$update documentos_campo_exclusoes set motivo = 'outro' where documento_id = 'bbbb0033-0000-0000-0000-0000000000d1'$$, 'bloqueado');
select testar('a exclusão não se apaga',
  $$delete from documentos_campo_exclusoes where documento_id = 'bbbb0033-0000-0000-0000-0000000000d1'$$, 'bloqueado');
select testar('o excluído não se assina na tela',
  $$insert into documentos_campo_assinaturas (documento_id, nome, assinatura, assinou_em, via, registrado_por) values ('bbbb0033-0000-0000-0000-0000000000d1', 'X', 'data:image/png;base64,C', now(), 'tela', 'cccc0023-0000-0000-0000-00000000000c')$$, 'bloqueado');
select testar('a lista diz que está excluído',
  $$select 1 from v_documentos_campo where id = 'bbbb0033-0000-0000-0000-0000000000d1' and excluido_motivo = 'aberto no cliente errado'$$, 'permitido');
reset role;
select testar('(conferência) a exclusão ficou como entrou',
  $$select 1 from documentos_campo_exclusoes where documento_id = 'bbbb0033-0000-0000-0000-0000000000d1' and motivo = 'aberto no cliente errado'$$, 'permitido');

select link_token as token from documentos_campo where id = 'bbbb0033-0000-0000-0000-0000000000d1' \gset
set role anon;
select testar('o excluído não se assina pelo link',
  format($$select assinar_documento_pelo_link(%L, 'X', null, null, 'data:image/png;base64,C')$$, :'token'), 'erro: Este documento foi excluído pela Nova Opção e não vale mais.');
select testar('o link diz que foi excluído',
  format($$select 1 where (documento_pelo_link(%L) ->> 'excluido')::boolean$$, :'token'), 'permitido');
reset role;

-- O PCM exclui o assinado e desfaz a exclusão do primeiro.
set role authenticated;
set request.jwt.claim.sub = 'bbbb0023-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0023-0000-0000-0000-00000000000b"}';
select testar('o escritório exclui o já assinado',
  $$insert into documentos_campo_exclusoes (documento_id, motivo) values ('bbbb0033-0000-0000-0000-0000000000d2', 'duplicado')$$, 'permitido');
select testar('desfazer: o documento volta',
  $$insert into documentos_campo_exclusoes (documento_id, excluido, motivo) values ('bbbb0033-0000-0000-0000-0000000000d1', false, 'era o cliente certo')$$, 'permitido');
select testar('desfeito, a lista não o dá como excluído',
  $$select 1 from v_documentos_campo where id = 'bbbb0033-0000-0000-0000-0000000000d1' and excluido_em is null$$, 'permitido');
reset role;

-- limpeza
delete from documentos_campo_exclusoes where documento_id::text like 'bbbb0033-%';
delete from documentos_campo_assinaturas where documento_id::text like 'bbbb0033-%';
delete from documentos_campo where id::text like 'bbbb0033-%';
drop function testar(text, text, text);
