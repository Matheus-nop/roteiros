-- NÃO COLE NO SQL EDITOR. Teste da 0032 num Postgres local, depois da 0032
-- aplicada. Espera-se só "OK".
--   o PDF do contrato: o técnico lê o dele e não o do outro; sem login, a
--   tabela não abre (o cliente lê pelo link); não se edita nem se apaga; o
--   contrato não nasce sem PDF; e a correção administrativa não vale para ele.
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

-- O PCM sobe o contrato e o deixa como rascunho para o técnico terminar.
set role authenticated;
set request.jwt.claim.sub = 'bbbb0023-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0023-0000-0000-0000-00000000000b"}';
select testar('o PCM guarda o PDF do contrato',
  $$insert into documentos_campo_pdfs (id, nome, pdf) values ('bbbb0032-0000-0000-0000-00000000aa01', 'contrato.pdf', 'JVBERi0xLjQKJ')$$, 'permitido');
select testar('o que não é PDF não entra',
  $$insert into documentos_campo_pdfs (nome, pdf) values ('foto.png', 'iVBORw0KGgo')$$, 'recusado');
select testar('o rascunho do contrato vai para o técnico',
  $$insert into documentos_campo_rascunhos (id, tipo, dados, tecnico_id, pdf_id) values ('bbbb0032-0000-0000-0000-00000000aa02', 'CONTRATO', '{}', 'cccc0023-0000-0000-0000-0000000000c1', 'bbbb0032-0000-0000-0000-00000000aa01')$$, 'permitido');
select testar('o contrato não nasce sem o PDF',
  $$insert into documentos_campo (tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em) values ('CONTRATO', '{}', 'PCM', 'data:image/png;base64,AAA', now())$$, 'recusado');
select testar('com o PDF, nasce',
  $$insert into documentos_campo (id, tipo, dados, nosso_nome, nossa_assinatura, nosso_assinou_em, pdf_id) values ('bbbb0032-0000-0000-0000-0000000000d1', 'CONTRATO', '{}', 'PCM', 'data:image/png;base64,AAA', now(), 'bbbb0032-0000-0000-0000-00000000aa01')$$, 'permitido');
select testar('o PDF não se edita',
  $$update documentos_campo_pdfs set pdf = 'JVBERi0xLjQKX' where id = 'bbbb0032-0000-0000-0000-00000000aa01'$$, 'bloqueado');
select testar('o PDF não se apaga',
  $$delete from documentos_campo_pdfs where id = 'bbbb0032-0000-0000-0000-00000000aa01'$$, 'bloqueado');
select testar('a correção sem assinatura não vale para o contrato',
  $$select corrigir_documento_campo('bbbb0032-0000-0000-0000-0000000000d1', '{"cliente":"X"}', 'nome errado')$$, 'erro: O contrato não se corrige sem assinatura: o que foi assinado é o PDF. Use o Alterar, com o PDF certo.');
select testar('nem para virar contrato um comprovante',
  $$select corrigir_documento_campo((select id from documentos_campo where tipo = 'ENTREGA_LOCACAO' and not exists (select 1 from documentos_campo s where s.substitui_id = documentos_campo.id) limit 1), '{"cliente":"X"}', 'era contrato', 'CONTRATO')$$, 'erro: O contrato não se corrige sem assinatura: o que foi assinado é o PDF. Use o Alterar, com o PDF certo.');
reset role;
select testar('(conferência) o PDF continua como entrou',
  $$select 1 from documentos_campo_pdfs where id = 'bbbb0032-0000-0000-0000-00000000aa01' and pdf = 'JVBERi0xLjQKJ'$$, 'permitido');

-- O técnico do rascunho lê o PDF; o outro técnico, não.
set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select testar('o técnico do rascunho lê o PDF',
  $$select 1 from documentos_campo_pdfs where id = 'bbbb0032-0000-0000-0000-00000000aa01'$$, 'permitido');
reset role;

set role authenticated;
set request.jwt.claim.sub = 'dddd0023-0000-0000-0000-00000000000d';
set request.jwt.claims = '{"sub":"dddd0023-0000-0000-0000-00000000000d"}';
select testar('o outro técnico não lê o PDF',
  $$select 1 from documentos_campo_pdfs where id = 'bbbb0032-0000-0000-0000-00000000aa01'$$, 'sem efeito');
reset role;

-- Sem login: a tabela fechada; o link entrega o PDF do documento dele.
select link_token as token from documentos_campo where id = 'bbbb0032-0000-0000-0000-0000000000d1' \gset
set role anon;
select testar('sem login, a tabela do PDF não abre',
  $$select 1 from documentos_campo_pdfs$$, 'bloqueado');
select testar('sem login, o documento não se lê por fora do link',
  $$select 1 from documentos_campo$$, 'bloqueado');
select testar('pelo link, o cliente recebe o PDF',
  format($$select 1 where documento_pelo_link(%L) ->> 'pdf' = 'JVBERi0xLjQKJ'$$, :'token'), 'permitido');
reset role;

-- limpeza (append-only só para quem usa o app; o dono do banco limpa)
delete from documentos_campo where id = 'bbbb0032-0000-0000-0000-0000000000d1';
delete from documentos_campo_rascunhos where id = 'bbbb0032-0000-0000-0000-00000000aa02';
delete from documentos_campo_pdfs where id = 'bbbb0032-0000-0000-0000-00000000aa01';
drop function testar(text, text, text);
