-- NÃO COLE NO SQL EDITOR. Teste da 0024 num Postgres local com as migrações
-- do Roteiros e o schema do CRM (ou um esqueleto dele: crm.empresas,
-- crm.contatos, crm.cotacoes) e os usuários de testar-rls-0023.sql.
-- Espera-se: o técnico acha pela razão, pelo CNPJ, pelo código do Sisloc e
-- pelo cliente do card; menos de 3 letras não lista nada; SEM_ACESSO recebe
-- "Sem acesso." e o anon "permission denied".
set role authenticated;
set request.jwt.claim.sub = 'cccc0023-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0023-0000-0000-0000-00000000000c"}';
select 'tecnico busca bracos' as caso, nome, documento, endereco, telefone, contato from public.clientes_do_crm('brac');
select 'por cnpj' as caso, nome from public.clientes_do_crm('07.792.269');
select 'por codigo sisloc' as caso, nome from public.clientes_do_crm('1234');
select 'menos de 3 letras' as caso, count(*) from public.clientes_do_crm('br');
select 'pelo cliente do card' as caso, nome, endereco from public.clientes_do_crm(null, 'cccc0023-0000-0000-0000-0000000000c1');
reset role;
set role authenticated;
set request.jwt.claims = '{"sub":"aaaa0023-0000-0000-0000-00000000000a"}';
set request.jwt.claim.sub = 'aaaa0023-0000-0000-0000-00000000000a';
select 'sem acesso' as caso, count(*) from public.clientes_do_crm('brac');
reset role;
set role anon;
select 'anon' as caso, count(*) from public.clientes_do_crm('brac');
