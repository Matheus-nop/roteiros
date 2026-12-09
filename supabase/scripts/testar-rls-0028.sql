-- NÃO COLE NO SQL EDITOR. Teste da 0028 num Postgres local, depois de
-- testar-rls-0023.sql e testar-rls-0026.sql. Espera-se só "OK".
--   1. o técnico não corrige (usa o Alterar);
--   2. o escritório corrige com motivo: revisão com o mesmo número, os dados
--      novos, a nossa assinatura e a do cliente da original, com a hora dela;
--   3. sem motivo, ou no documento já substituído, recusa;
--   4. a correção não se grava nem se apaga à mão.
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

-- Um documento assinado do técnico, gravado por fora da RLS.
insert into documentos_campo (id, tipo, tecnico_id, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, criado_por, criado_em)
values ('cccc0028-0000-0000-0000-0000000000d1', 'DEVOLUCAO', 'cccc0023-0000-0000-0000-0000000000c1', '{"cliente":"aguas do rio"}',
        'TECNICO', 'data:image/png;base64,NOSSA', '2026-12-09 14:00', 'cccc0023-0000-0000-0000-00000000000c', '2026-12-09 14:00')
on conflict (id) do nothing;
insert into documentos_campo_assinaturas (documento_id, nome, assinatura, assinou_em, via, registrado_por)
select 'cccc0028-0000-0000-0000-0000000000d1', 'STEFANY', 'data:image/png;base64,CLIENTE', '2026-12-09 14:05', 'tela', 'cccc0023-0000-0000-0000-00000000000c'
 where not exists (select 1 from documentos_campo_assinaturas where documento_id = 'cccc0028-0000-0000-0000-0000000000d1');

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('TECNICO corrige o documento assinado',
  $$select public.corrigir_documento_campo('cccc0028-0000-0000-0000-0000000000d1', '{"cliente":"ÁGUAS DO RIO 4 SPE S.A."}', 'nome do CRM')$$,
  'bloqueado');  -- 42501: "Só o escritório corrige documento assinado. O técnico usa o Alterar."
select testar('TECNICO grava a correção à mão',
  $$insert into documentos_campo_correcoes (documento_id, original_id, motivo, corrigido_por) values ('cccc0028-0000-0000-0000-0000000000d1', 'cccc0028-0000-0000-0000-0000000000d1', 'x', 'cccc0023-0000-0000-0000-00000000000c')$$, 'bloqueado');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'bbbb0023-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0023-0000-0000-0000-00000000000b"}';
select testar('PCM corrige sem motivo',
  $$select public.corrigir_documento_campo('cccc0028-0000-0000-0000-0000000000d1', '{"cliente":"X"}', '  ')$$, 'erro: Diga o motivo da correção.');
select testar('PCM corrige com motivo',
  $$select public.corrigir_documento_campo('cccc0028-0000-0000-0000-0000000000d1', '{"cliente":"ÁGUAS DO RIO 4 SPE S.A.","equipamentos":[{"descricao":"CORTADORA"}]}', 'nome do CRM e equipamento esquecido')$$, 'permitido');
select testar('a revisão: mesmo número, rev. 1, dados novos e a nota',
  $$select 1 from v_documentos_campo r join documentos_campo o on o.id = 'cccc0028-0000-0000-0000-0000000000d1'
     where r.substitui_id = o.id and r.numero_base = o.numero and r.revisao = 1
       and r.dados->>'cliente' = 'ÁGUAS DO RIO 4 SPE S.A.' and r.correcao_motivo = 'nome do CRM e equipamento esquecido'$$, 'permitido');
select testar('as assinaturas vieram da original, com a hora dela',
  $$select 1 from v_documentos_campo r where r.substitui_id = 'cccc0028-0000-0000-0000-0000000000d1'
     and r.nossa_assinatura = 'data:image/png;base64,NOSSA' and r.nosso_assinou_em = '2026-12-09 14:00'
     and r.cliente_assinatura = 'data:image/png;base64,CLIENTE' and r.cliente_assinou_em = '2026-12-09 14:05'
     and r.cliente_via = 'correcao' and r.tecnico_id = 'cccc0023-0000-0000-0000-0000000000c1'$$, 'permitido');
select testar('a original continua como era',
  $$select 1 from v_documentos_campo where id = 'cccc0028-0000-0000-0000-0000000000d1' and dados->>'cliente' = 'aguas do rio' and substituido_por_id is not null and cliente_nome = 'STEFANY'$$, 'permitido');
select testar('corrigir a original de novo',
  $$select public.corrigir_documento_campo('cccc0028-0000-0000-0000-0000000000d1', '{"cliente":"Y"}', 'outra')$$, 'erro: Este documento já foi alterado: corrija a revisão que vale.');
select testar('PCM apaga a correção',
  $$delete from documentos_campo_correcoes$$, 'bloqueado');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('o técnico vê a revisão corrigida, com a nota',
  $$select 1 from v_documentos_campo where substitui_id = 'cccc0028-0000-0000-0000-0000000000d1' and correcao_motivo is not null$$, 'permitido');
reset role;

set role anon;
reset request.jwt.claim.sub;
set request.jwt.claims = '{}';
select testar('anon corrige',
  $$select public.corrigir_documento_campo('cccc0028-0000-0000-0000-0000000000d1', '{}', 'x')$$, 'bloqueado');
reset role;
drop function testar(text, text, text);
