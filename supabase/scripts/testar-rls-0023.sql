-- #####################################################################
-- ##  NÃO COLE ESTE ARQUIVO NO SQL EDITOR DO SUPABASE.               ##
-- ##  Ele é o TESTE, e usa comandos do psql (\set, set role) que o   ##
-- ##  editor não entende. No Supabase roda a MIGRAÇÃO:               ##
-- ##  migrations/0023_documentos_de_campo.sql                        ##
-- #####################################################################
--
-- Prova da 0023: o documento de campo assinado
--
--   psql -d SEUBANCO -f supabase/scripts/testar-rls-0023.sql
--
-- Espera-se só "OK" e nenhuma "FALHOU". O que se prova:
--   1. o técnico grava documento só em nome dele e com o técnico dele;
--   2. o técnico não lê nem assina o documento de outro técnico;
--   3. ninguém edita nem apaga documento nem assinatura — nem o PCM;
--   4. o técnico não marca "lançado no Sisloc"; o escritório marca;
--   5. o link: o anon não lê tabela, lê só o documento do token e assina uma
--      vez; o link vencido e o token errado são recusados;
--   6. SEM_ACESSO não lê nada.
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
  raise notice '%  % (esperado %) → %', case when deu = esperado then 'OK    ' else 'FALHOU' end, rpad(rotulo, 46), rpad(esperado, 10), deu;
end $$;

insert into auth.users (id, email) values
  ('aaaa0023-0000-0000-0000-00000000000a', 'semacesso0023@teste'),
  ('bbbb0023-0000-0000-0000-00000000000b', 'pcm0023@teste'),
  ('cccc0023-0000-0000-0000-00000000000c', 'tecnico0023@teste'),
  ('dddd0023-0000-0000-0000-00000000000d', 'outrotec0023@teste')
on conflict (id) do nothing;

insert into tecnicos (id, nome) values
  ('cccc0023-0000-0000-0000-0000000000c1', 'TECNICO 0023'),
  ('dddd0023-0000-0000-0000-0000000000d1', 'OUTRO TECNICO 0023')
on conflict (id) do nothing;

insert into perfis (id, nome, papel, tecnico_id) values
  ('aaaa0023-0000-0000-0000-00000000000a', 'Sem acesso', 'SEM_ACESSO', null),
  ('bbbb0023-0000-0000-0000-00000000000b', 'PCM',        'PCM',        null),
  ('cccc0023-0000-0000-0000-00000000000c', 'Técnico',    'TECNICO',    'cccc0023-0000-0000-0000-0000000000c1'),
  ('dddd0023-0000-0000-0000-00000000000d', 'Outro',      'TECNICO',    'dddd0023-0000-0000-0000-0000000000d1')
on conflict (id) do update set papel = excluded.papel, tecnico_id = excluded.tecnico_id;

-- Um documento do outro técnico e um vencido, gravados por fora da RLS.
insert into documentos_campo (id, tipo, tecnico_id, dados, nosso_nome, nossa_assinatura, nosso_assinou_em,
                              link_token, criado_por, criado_em)
values ('eeee0023-0000-0000-0000-00000000000e', 'DEVOLUCAO', 'dddd0023-0000-0000-0000-0000000000d1', '{}',
        'OUTRO', 'data:image/png;base64,AAA', now(), 'eeee0023-0000-0000-0000-0000000000a1',
        'dddd0023-0000-0000-0000-00000000000d', now()),
       ('ffff0023-0000-0000-0000-00000000000f', 'ENTREGA_LOCACAO', null, '{}',
        'COMERCIAL', 'data:image/png;base64,AAA', now(), 'ffff0023-0000-0000-0000-0000000000a1',
        'bbbb0023-0000-0000-0000-00000000000b', now() - interval '20 days')
on conflict (id) do nothing;

-- 1 e 2. O técnico
set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('TECNICO grava o próprio documento',
  $$insert into documentos_campo (id, tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id) values ('cccc0023-0000-0000-0000-0000000000d0', 'MANUTENCAO_LOCAL', '{}', 'TECNICO', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-0000000000c1')$$, 'permitido');
select testar('TECNICO grava em nome do outro técnico',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id) values ('MANUTENCAO_LOCAL', '{}', 'TECNICO', 'data:image/png;base64,AAA', now(), 'dddd0023-0000-0000-0000-0000000000d1')$$, 'bloqueado');
select testar('TECNICO grava sem técnico (como escritório)',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em) values ('MANUTENCAO_LOCAL', '{}', 'TECNICO', 'data:image/png;base64,AAA', now())$$, 'bloqueado');
select testar('TECNICO grava com outro usuário como autor',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id, criado_por) values ('MANUTENCAO_LOCAL', '{}', 'TECNICO', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-0000000000c1', 'bbbb0023-0000-0000-0000-00000000000b')$$, 'bloqueado');
select testar('documento sem a nossa assinatura',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id) values ('MANUTENCAO_LOCAL', '{}', 'TECNICO', '', now(), 'cccc0023-0000-0000-0000-0000000000c1')$$, 'recusado');
select testar('TECNICO colhe a assinatura do cliente na tela',
  $$insert into documentos_campo_assinaturas (documento_id, nome, assinatura, via, registrado_por) values ('cccc0023-0000-0000-0000-0000000000d0', 'CLIENTE', 'data:image/png;base64,BBB', 'tela', 'cccc0023-0000-0000-0000-00000000000c')$$, 'permitido');
select testar('TECNICO assina o documento do outro técnico',
  $$insert into documentos_campo_assinaturas (documento_id, nome, assinatura, via, registrado_por) values ('eeee0023-0000-0000-0000-00000000000e', 'CLIENTE', 'data:image/png;base64,BBB', 'tela', 'cccc0023-0000-0000-0000-00000000000c')$$, 'bloqueado');
select testar('TECNICO grava assinatura como se fosse link',
  $$insert into documentos_campo_assinaturas (documento_id, nome, assinatura, via, registrado_por) values ('cccc0023-0000-0000-0000-0000000000d0', 'CLIENTE', 'data:image/png;base64,BBB', 'link', 'cccc0023-0000-0000-0000-00000000000c')$$, 'bloqueado');
select testar('TECNICO lê o documento do outro técnico',
  $$select 1 from documentos_campo where id = 'eeee0023-0000-0000-0000-00000000000e'$$, 'sem efeito');
select testar('TECNICO lê o próprio documento, assinado',
  $$select 1 from v_documentos_campo where id = 'cccc0023-0000-0000-0000-0000000000d0' and cliente_nome = 'CLIENTE'$$, 'permitido');
select testar('TECNICO edita o documento',
  $$update documentos_campo set nosso_nome = 'OUTRO' where tecnico_id = 'cccc0023-0000-0000-0000-0000000000c1'$$, 'bloqueado');
select testar('TECNICO troca a assinatura do cliente',
  $$update documentos_campo_assinaturas set nome = 'OUTRO'$$, 'bloqueado');
select testar('TECNICO marca lançado no Sisloc',
  $$insert into documentos_campo_lancamentos (documento_id) values ('cccc0023-0000-0000-0000-0000000000d0')$$, 'bloqueado');
reset role;

-- 3 e 4. O escritório
set role authenticated;
set request.jwt.claim.sub = 'bbbb0023-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0023-0000-0000-0000-00000000000b"}';
select testar('PCM emite documento sem técnico',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em) values ('ENTREGA_LOCACAO', '{}', 'COMERCIAL', 'data:image/png;base64,AAA', now())$$, 'permitido');
select testar('PCM lê o documento de qualquer técnico',
  $$select 1 from documentos_campo where id = 'eeee0023-0000-0000-0000-00000000000e'$$, 'permitido');
select testar('PCM marca lançado no Sisloc',
  $$insert into documentos_campo_lancamentos (documento_id) values ('eeee0023-0000-0000-0000-00000000000e')$$, 'permitido');
select testar('a view mostra o lançado',
  $$select 1 from v_documentos_campo where id = 'eeee0023-0000-0000-0000-00000000000e' and lancado_no_sisloc$$, 'permitido');
select testar('PCM apaga o documento',
  $$delete from documentos_campo where id = 'eeee0023-0000-0000-0000-00000000000e'$$, 'bloqueado');
select testar('PCM apaga a assinatura',
  $$delete from documentos_campo_assinaturas$$, 'bloqueado');
select testar('PCM apaga o lançamento',
  $$delete from documentos_campo_lancamentos$$, 'bloqueado');
reset role;

-- 5. O link, sem login
set role anon;
reset request.jwt.claim.sub;
set request.jwt.claims = '{}';
select testar('anon lê a tabela de documentos',
  $$select 1 from documentos_campo$$, 'bloqueado');
select testar('anon lê o documento do token',
  $$select 1 where public.documento_pelo_link('eeee0023-0000-0000-0000-0000000000a1') ->> 'nosso_nome' = 'OUTRO'$$, 'permitido');
select testar('anon com token errado não vê nada',
  $$select 1 where public.documento_pelo_link(gen_random_uuid()) is not null$$, 'sem efeito');
select testar('anon assina pelo link',
  $$select public.assinar_documento_pelo_link('eeee0023-0000-0000-0000-0000000000a1', 'GLAUBER', 'ADMINISTRATIVO', '123', 'data:image/png;base64,CCC')$$, 'permitido');
select testar('anon assina de novo o mesmo documento',
  $$select public.assinar_documento_pelo_link('eeee0023-0000-0000-0000-0000000000a1', 'OUTRO', null, null, 'data:image/png;base64,CCC')$$, 'erro: Este documento já foi assinado.');
select testar('anon assina o link vencido',
  $$select public.assinar_documento_pelo_link('ffff0023-0000-0000-0000-0000000000a1', 'X', null, null, 'data:image/png;base64,CCC')$$, 'erro: Este link venceu. Peça um novo documento.');
select testar('anon assina com token errado',
  $$select public.assinar_documento_pelo_link(gen_random_uuid(), 'X', null, null, 'data:image/png;base64,CCC')$$, 'erro: Link inválido.');
reset role;

-- 6. SEM_ACESSO
set role authenticated;
set request.jwt.claim.sub = 'aaaa0023-0000-0000-0000-00000000000a';
set request.jwt.claims = '{"sub":"aaaa0023-0000-0000-0000-00000000000a"}';
select testar('SEM_ACESSO lê documentos',
  $$select 1 from documentos_campo$$, 'sem efeito');
select testar('SEM_ACESSO emite documento',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em) values ('ENTREGA_LOCACAO', '{}', 'X', 'data:image/png;base64,AAA', now())$$, 'bloqueado');
reset role;

drop function testar(text, text, text);
