-- NÃO COLE NO SQL EDITOR. Teste da 0026 num Postgres local, depois de
-- testar-rls-0023.sql (que cria os usuários e os técnicos). Espera-se só "OK".
--   1. a assinatura do cliente se retira com motivo e se colhe de novo — mas
--      nunca duas valendo ao mesmo tempo;
--   2. alterar é revisão: mesmo número, rev. 1, uma vez só, só do que alcança;
--   3. o substituído não aceita mais assinatura, nem na tela nem pelo link;
--   4. o rascunho se edita e se apaga, e o técnico vê o dele e o passado a ele.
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
    when unique_violation then deu := 'repetido';
    when others then deu := 'erro: ' || sqlerrm;
  end;
  raise notice '%  % (esperado %) → %', case when deu = esperado then 'OK    ' else 'FALHOU' end, rpad(rotulo, 50), rpad(esperado, 10), deu;
end $$;

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('TECNICO emite o documento D1',
  $$insert into documentos_campo (id, tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id, link_token) values ('cccc0026-0000-0000-0000-0000000000d1', 'DEVOLUCAO', '{}', 'TECNICO', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-0000000000c1', 'cccc0026-0000-0000-0000-0000000000a1')$$, 'permitido');
select testar('o cliente assina D1 na tela',
  $$insert into documentos_campo_assinaturas (documento_id, nome, assinatura, via, registrado_por) values ('cccc0026-0000-0000-0000-0000000000d1', 'PRIMEIRO', 'data:image/png;base64,BBB', 'tela', 'cccc0023-0000-0000-0000-00000000000c')$$, 'permitido');
select testar('uma segunda assinatura com a primeira valendo',
  $$insert into documentos_campo_assinaturas (documento_id, nome, assinatura, via, registrado_por) values ('cccc0026-0000-0000-0000-0000000000d1', 'SEGUNDO', 'data:image/png;base64,BBB', 'tela', 'cccc0023-0000-0000-0000-00000000000c')$$, 'bloqueado');
select testar('retirar a assinatura sem motivo',
  $$insert into documentos_campo_assinatura_retiradas (assinatura_id, motivo) select id, ' ' from documentos_campo_assinaturas where documento_id = 'cccc0026-0000-0000-0000-0000000000d1'$$, 'recusado');
select testar('retirar a assinatura com motivo',
  $$insert into documentos_campo_assinatura_retiradas (assinatura_id, motivo) select id, 'assinou o porteiro' from documentos_campo_assinaturas where documento_id = 'cccc0026-0000-0000-0000-0000000000d1'$$, 'permitido');
select testar('colher de novo depois de retirar',
  $$insert into documentos_campo_assinaturas (documento_id, nome, assinatura, via, registrado_por) values ('cccc0026-0000-0000-0000-0000000000d1', 'ENGENHEIRO', 'data:image/png;base64,CCC', 'tela', 'cccc0023-0000-0000-0000-00000000000c')$$, 'permitido');
select testar('a view mostra a nova e conta a retirada',
  $$select 1 from v_documentos_campo where id = 'cccc0026-0000-0000-0000-0000000000d1' and cliente_nome = 'ENGENHEIRO' and assinaturas_retiradas = 1$$, 'permitido');
select testar('apagar a assinatura retirada',
  $$delete from documentos_campo_assinaturas where documento_id = 'cccc0026-0000-0000-0000-0000000000d1'$$, 'bloqueado');
select testar('alterar D1: a revisão D2',
  $$insert into documentos_campo (id, tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id, substitui_id) values ('cccc0026-0000-0000-0000-0000000000d2', 'DEVOLUCAO', '{}', 'TECNICO', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-0000000000c1', 'cccc0026-0000-0000-0000-0000000000d1')$$, 'permitido');
select testar('D2 sai com o número de D1 e rev. 1',
  $$select 1 from v_documentos_campo d2, documentos_campo d1 where d2.id = 'cccc0026-0000-0000-0000-0000000000d2' and d1.id = 'cccc0026-0000-0000-0000-0000000000d1' and d2.numero_base = d1.numero and d2.revisao = 1 and d2.origem_id = d1.id$$, 'permitido');
select testar('D1 aparece substituído por D2',
  $$select 1 from v_documentos_campo where id = 'cccc0026-0000-0000-0000-0000000000d1' and substituido_por_id = 'cccc0026-0000-0000-0000-0000000000d2'$$, 'permitido');
select testar('alterar D1 de novo (segunda revisão viva)',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id, substitui_id) values ('DEVOLUCAO', '{}', 'TECNICO', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-0000000000c1', 'cccc0026-0000-0000-0000-0000000000d1')$$, 'repetido');
select testar('alterar D2: a revisão D3 é rev. 2',
  $$insert into documentos_campo (id, tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id, substitui_id) values ('cccc0026-0000-0000-0000-0000000000d3', 'DEVOLUCAO', '{}', 'TECNICO', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-0000000000c1', 'cccc0026-0000-0000-0000-0000000000d2')$$, 'permitido');
select testar('D3 mantém a origem em D1, rev. 2',
  $$select 1 from v_documentos_campo where id = 'cccc0026-0000-0000-0000-0000000000d3' and origem_id = 'cccc0026-0000-0000-0000-0000000000d1' and revisao = 2$$, 'permitido');
select testar('TECNICO altera o documento do outro técnico',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, tecnico_id, substitui_id) values ('DEVOLUCAO', '{}', 'TECNICO', 'data:image/png;base64,AAA', now(), 'cccc0023-0000-0000-0000-0000000000c1', 'eeee0023-0000-0000-0000-00000000000e')$$, 'bloqueado');
select testar('retirar a de D1 e assinar o substituído na tela',
  $$with r as (insert into documentos_campo_assinatura_retiradas (assinatura_id, motivo) select id, 'teste' from v_documentos_campo_assinatura_valida where documento_id = 'cccc0026-0000-0000-0000-0000000000d1' returning 1) insert into documentos_campo_assinaturas (documento_id, nome, assinatura, via, registrado_por) select 'cccc0026-0000-0000-0000-0000000000d1', 'X', 'data:image/png;base64,CCC', 'tela', 'cccc0023-0000-0000-0000-00000000000c' from r$$, 'bloqueado');
-- 4. rascunho
select testar('TECNICO cria o próprio rascunho',
  $$insert into documentos_campo_rascunhos (id, tipo, dados) values ('cccc0026-0000-0000-0000-0000000000f1', 'ENTREGA_LOCACAO', '{}')$$, 'permitido');
select testar('TECNICO edita o rascunho',
  $$update documentos_campo_rascunhos set dados = '{"cliente":"X"}' where id = 'cccc0026-0000-0000-0000-0000000000f1'$$, 'permitido');
select testar('TECNICO passa o rascunho para outro técnico',
  $$update documentos_campo_rascunhos set tecnico_id = 'dddd0023-0000-0000-0000-0000000000d1' where id = 'cccc0026-0000-0000-0000-0000000000f1'$$, 'bloqueado');
select testar('TECNICO apaga o rascunho',
  $$delete from documentos_campo_rascunhos where id = 'cccc0026-0000-0000-0000-0000000000f1'$$, 'permitido');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'bbbb0023-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0023-0000-0000-0000-00000000000b"}';
select testar('PCM começa no PC e passa ao técnico',
  $$insert into documentos_campo_rascunhos (id, tipo, dados, tecnico_id) values ('bbbb0026-0000-0000-0000-0000000000f2', 'ENTREGA_LOCACAO', '{}', 'cccc0023-0000-0000-0000-0000000000c1')$$, 'permitido');
select testar('PCM guarda outro só para ele',
  $$insert into documentos_campo_rascunhos (id, tipo, dados) values ('bbbb0026-0000-0000-0000-0000000000f3', 'ENTREGA_LOCACAO', '{}')$$, 'permitido');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('TECNICO vê o rascunho passado a ele',
  $$select 1 from documentos_campo_rascunhos where id = 'bbbb0026-0000-0000-0000-0000000000f2'$$, 'permitido');
select testar('TECNICO termina no celular (edita)',
  $$update documentos_campo_rascunhos set dados = '{"cliente":"Y"}' where id = 'bbbb0026-0000-0000-0000-0000000000f2'$$, 'permitido');
select testar('TECNICO vê o rascunho do PCM que não é dele',
  $$select 1 from documentos_campo_rascunhos where id = 'bbbb0026-0000-0000-0000-0000000000f3'$$, 'sem efeito');
reset role;

-- 3. o link do substituído
set role anon;
reset request.jwt.claim.sub;
set request.jwt.claims = '{}';
select testar('anon assina pelo link do substituído',
  $$select public.assinar_documento_pelo_link('cccc0026-0000-0000-0000-0000000000a1', 'X', null, null, 'data:image/png;base64,CCC')$$, 'erro: Este documento foi alterado. Peça o link da versão nova.');
select testar('o link do substituído avisa',
  $$select 1 where (public.documento_pelo_link('cccc0026-0000-0000-0000-0000000000a1') ->> 'substituido')::boolean$$, 'permitido');
reset role;
drop function testar(text, text, text);
