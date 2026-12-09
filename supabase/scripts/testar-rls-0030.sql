-- NÃO COLE NO SQL EDITOR. Teste da 0030 num Postgres local, depois de
-- testar-rls-0023.sql. Espera-se só "OK".
--   a correção troca o tipo, mantém as assinaturas, guarda o tipo de antes;
--   tipo que não existe é recusado; o técnico continua barrado.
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
  raise notice '%  % (esperado %) → %', case when deu = esperado then 'OK    ' else 'FALHOU' end, rpad(rotulo, 52), rpad(esperado, 10), deu;
end $$;

insert into documentos_campo (id, tipo, tecnico_id, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, criado_por, criado_em)
values ('cccc0030-0000-0000-0000-0000000000d1', 'ENTREGA_LOCACAO', 'cccc0023-0000-0000-0000-0000000000c1', '{"cliente":"X"}',
        'TECNICO', 'data:image/png;base64,NOSSA', '2026-12-09 15:00', 'cccc0023-0000-0000-0000-00000000000c', '2026-12-09 15:00')
on conflict (id) do nothing;
insert into documentos_campo_assinaturas (documento_id, nome, assinatura, assinou_em, via, registrado_por)
select 'cccc0030-0000-0000-0000-0000000000d1', 'CLIENTE', 'data:image/png;base64,CLIENTE', '2026-12-09 15:05', 'tela', 'cccc0023-0000-0000-0000-00000000000c'
 where not exists (select 1 from documentos_campo_assinaturas where documento_id = 'cccc0030-0000-0000-0000-0000000000d1');

set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('TECNICO troca o tipo pela correção',
  $$select public.corrigir_documento_campo('cccc0030-0000-0000-0000-0000000000d1', '{"cliente":"X"}', 'tipo errado', 'ENTREGA_POS_MANUTENCAO')$$, 'bloqueado');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'bbbb0023-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0023-0000-0000-0000-00000000000b"}';
select testar('tipo que não existe',
  $$select public.corrigir_documento_campo('cccc0030-0000-0000-0000-0000000000d1', '{"cliente":"X"}', 'tipo errado', 'QUALQUER')$$, 'recusado');
select testar('PCM troca para entrega após manutenção',
  $$select public.corrigir_documento_campo('cccc0030-0000-0000-0000-0000000000d1', '{"cliente":"X"}', 'tipo errado', 'ENTREGA_POS_MANUTENCAO')$$, 'permitido');
select testar('a revisão tem o tipo novo, as assinaturas e o tipo de antes',
  $$select 1 from v_documentos_campo where substitui_id = 'cccc0030-0000-0000-0000-0000000000d1'
     and tipo = 'ENTREGA_POS_MANUTENCAO' and correcao_tipo_anterior = 'ENTREGA_LOCACAO'
     and nossa_assinatura = 'data:image/png;base64,NOSSA' and cliente_assinatura = 'data:image/png;base64,CLIENTE'
     and cliente_assinou_em = '2026-12-09 15:05'$$, 'permitido');
select testar('a original continua entrega de locação',
  $$select 1 from documentos_campo where id = 'cccc0030-0000-0000-0000-0000000000d1' and tipo = 'ENTREGA_LOCACAO'$$, 'permitido');
reset role;
drop function testar(text, text, text);
