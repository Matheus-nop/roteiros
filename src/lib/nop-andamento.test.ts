import { test } from 'node:test'
import { strictEqual as e, ok } from 'node:assert'
import { andamentoDoDia, andamentoDoTecnico, noRelogio } from './nop-andamento.ts'
import { paraHora, paraMinutos, PARAMETROS_PADRAO as P } from './nop.ts'
import type { Demanda, Tecnico } from './types.ts'

const DIA = '2026-12-29'
let n = 0
function d(tecnico: string, cliente: string, local: string, tipo: Demanda['tipo'], extra: Partial<Demanda> = {}): Demanda {
  n++
  return {
    id: `d${n}`, numero: n, om: `OS${n}`, cliente_id: null, cliente_nome: cliente, local, tipo,
    equipamento_id: null, equipamento_nome: 'EQUIP', patrimonio: `P-${n}`, quantidade: 1, unidade: null,
    tecnico_id: tecnico, veiculo: `VEIC-${tecnico}`, data_abertura: null, data_planejada: DIA, data_reagendada: null,
    status: 'EM_DESLOCAMENTO', status_separacao: 'SEPARADO', separado_por: null, data_separacao: null,
    conferencia: 'NAO_CONFERIDO', conferido_por: null, conferido_em: null, divergencia: null,
    ordem_parada: n * 10, origem: null, herdado_de_pendencia: false, observacao: null, finalizado_em: null,
    created_at: '', updated_at: '', created_by: null, ...extra,
  }
}
const as = (hhmm: string) => `${DIA}T${hhmm}:00-03:00`
const feito = (x: Demanda, hhmm: string): Demanda => ({ ...x, status: 'FINALIZADO', finalizado_em: as(hhmm) })
const relogio = (hhmm: string) => ({ data: DIA, min: paraMinutos(hhmm) })
const IGOR = { id: 'igor', nome: 'Igor' }

// O dia do Igor, como o NOP prevê: volta à base às 12:05.
//  1 DRACHMA 07:50–08:15 · 2 OPÇÃO 08:35–09:00 · 3 ÁGUAS Penha (2) 09:20–10:00
//  4 ÁGUAS Vila Kosmos 10:20–10:45 · 5 NI Nova Iguaçu 11:15–11:40
function diaDoIgor(): Demanda[] {
  return [
    d('igor', 'DRACHMA', 'CORDOVIL - ZONA NORTE', 'MANUTENÇÃO'),
    d('igor', 'OPÇÃO', 'VILA DA PENHA - ZONA NORTE', 'RETIRADA'),
    d('igor', 'AGUAS', 'PENHA - ZONA NORTE', 'MANUTENÇÃO'),
    d('igor', 'AGUAS', 'PENHA - ZONA NORTE', 'MANUTENÇÃO'),
    d('igor', 'AGUAS', 'VILA KOSMOS - ZONA NORTE', 'RETORNO AO CLIENTE'),
    d('igor', 'NI', 'NOVA IGUAÇU - BAIXADA', 'MANUTENÇÃO'),
  ]
}

test('o relógio: o instante gravado em UTC vira a hora de São Paulo', () => {
  const r = noRelogio('2026-12-29T11:15:00Z')
  e(r.data, DIA); e(paraHora(r.min), '08:15')
  e(noRelogio('2026-12-30T02:30:00Z').data, DIA) // 23:30 do dia 29 em São Paulo
})

test('antes de sair, o andamento é o plano', () => {
  const a = andamentoDoTecnico(IGOR, DIA, diaDoIgor(), P, relogio('06:40'))
  e(paraHora(a.plano.chegadaNaBase), '12:05')
  e(a.voltaProjetada, a.plano.chegadaNaBase); e(a.atrasoMin, 0); e(a.ritmo, 'no_ritmo'); e(a.situacao, 'ok')
  e(a.paradasFeitas, 0); e(a.itensTotal, 6)
})

test('concluindo no horário previsto, está no ritmo', () => {
  const [a1, a2, ...resto] = diaDoIgor()
  const a = andamentoDoTecnico(IGOR, DIA, [feito(a1, '08:15'), feito(a2, '09:00'), ...resto], P, relogio('09:05'))
  e(a.paradasFeitas, 2); e(a.itensFeitos, 2); e(a.ritmo, 'no_ritmo')
  e(a.paradas[0].desvioMin, 0); e(a.paradas[1].desvioMin, 0)
  e(paraHora(a.voltaProjetada), '12:05'); e(a.atrasoMin, 0)
  e(paraHora(a.paradas[2].saidaProjetada!), '10:00')
})

test('a 1ª parada fechou 1h30 depois: o resto empurra junto e ele está atrasado', () => {
  const [a1, ...resto] = diaDoIgor()
  const a = andamentoDoTecnico(IGOR, DIA, [feito(a1, '09:45'), ...resto], P, relogio('09:50'))
  e(a.paradas[0].desvioMin, 90); e(a.ritmo, 'atrasado')
  // Na montagem ele voltava 12:05 e almoçava na base; 1h30 depois, passa do
  // meio-dia na rua e o almoço entra no caminho: 1h30 + 1h.
  e(a.atrasoMin, 150); e(paraHora(a.voltaProjetada), '14:35'); e(a.situacao, 'ok')
})

test('sem concluir nada às 10:30, com a 1ª prevista para 08:15: sem notícia, e a projeção parte de agora', () => {
  const a = andamentoDoTecnico(IGOR, DIA, diaDoIgor(), P, relogio('10:30'))
  e(a.ritmo, 'sem_noticia')
  ok(a.avisos.some(x => /Sem conclusão desde o início do dia; DRACHMA/.test(x.texto)), JSON.stringify(a.avisos))
  // Ele termina a 1ª, no mínimo, agora: 2h15 depois do previsto.
  e(paraHora(a.paradas[0].saidaProjetada!), '10:30'); e(a.atrasoMin, 135)
})

test('não iniciou a rota e nada concluído às 07:40: não saiu', () => {
  const its = diaDoIgor().map(x => ({ ...x, status: 'AGUARDANDO_SAIDA' as const }))
  const a = andamentoDoTecnico(IGOR, DIA, its, P, relogio('07:40'))
  e(a.ritmo, 'nao_saiu')
  ok(a.avisos[0].texto.startsWith('Nenhuma conclusão e a rota não foi iniciada às 07:40'))
})

test('parada pela metade: a projeção fica nela, sem estrada nem o tempo de chegar', () => {
  const [a1, a2, a3, ...resto] = diaDoIgor()
  const a = andamentoDoTecnico(IGOR, DIA, [feito(a1, '08:15'), feito(a2, '09:00'), feito(a3, '09:45'), ...resto], P, relogio('09:46'))
  e(a.paradas[2].estado, 'em_andamento')
  // falta um item de manutenção (15 min) ali mesmo
  e(paraHora(a.paradas[2].saidaProjetada!), '10:00')
})

test('tudo concluído: a volta é a última conclusão mais a estrada', () => {
  const its = diaDoIgor()
  const hs = ['08:10', '08:50', '09:30', '09:40', '10:10', '11:00']
  const a = andamentoDoTecnico(IGOR, DIA, its.map((x, i) => feito(x, hs[i])), P, relogio('11:05'))
  e(a.ritmo, 'concluido'); e(a.paradasFeitas, 5)
  e(paraHora(a.voltaProjetada), '11:25') // Baixada → base: o tempo fixo da mesma região
  e(a.avisos.length, 0)
})

test('fora da ordem e feito no local: avisa, e o feito no local não entra na previsão', () => {
  const [a1, a2, ...resto] = diaDoIgor()
  const local = feito(d('igor', 'OPÇÃO', 'VILA DA PENHA - ZONA NORTE', 'TROCA', { origem: 'NO_LOCAL', ordem_parada: a2.ordem_parada }), '08:20')
  const a = andamentoDoTecnico(IGOR, DIA, [a1, feito(a2, '08:15'), local, ...resto], P, relogio('08:25'))
  e(a.feitosNoLocal, 1); e(a.itensTotal, 7); e(paraHora(a.plano.chegadaNaBase), '12:05')
  // o feito no local conta na hora real da parada
  e(paraHora(a.paradas[1].concluidaAs!), '08:20')
  ok(a.avisos.some(x => x.texto.startsWith('Fora da ordem do roteiro: fez a parada 2 (OPÇÃO) antes da 1 (DRACHMA)')))
  ok(a.avisos.some(x => x.texto === 'Fez 1 a mais no local, fora do roteiro.'))
})

test('o dia: quem não fecha e quem tem folga aparecem juntos; o "Não deu" conta para quem saiu', () => {
  const rafael = Array.from({ length: 30 }, () => d('rafael', 'AEGEA', 'SÃO GONÇALO - LESTE', 'MANUTENÇÃO'))
  const igor = diaDoIgor()
  const naoDeu = { ...d('igor', 'X', 'MÉIER - ZONA NORTE', 'MANUTENÇÃO'), status: 'AGUARDANDO_ROTEIRIZACAO' as const, data_planejada: '2026-12-30',
    reagendado_de_tecnico_id: 'igor', reagendado_de_data: DIA, reagendado_em: as('09:00') }
  const tecnicos: Tecnico[] = [
    { id: 'igor', nome: 'Igor', veiculo_padrao: null, ativo: true, cor: null },
    { id: 'rafael', nome: 'Rafael', veiculo_padrao: null, ativo: true, cor: null },
  ]
  const dia = andamentoDoDia(DIA, [...rafael, ...igor, naoDeu], tecnicos, P, new Date(as('09:00')), { naoDeu: [naoDeu] })
  e(dia.andamentos.length, 2); e(dia.agora, paraMinutos('09:00'))
  const r = dia.andamentos.find(a => a.tecnicoId === 'rafael')!
  e(r.situacao, 'estoura')
  ok(r.avisos.some(x => x.gravidade === 'alerta' && x.texto.startsWith('No ritmo de agora volta às')))
  e(dia.andamentos.find(a => a.tecnicoId === 'igor')!.naoDeu, 1)
  ok(dia.avisosDoDia.some(x => x.texto.startsWith('Rafael não fecha o dia; tem folga: Igor (volta às 12:50)')), JSON.stringify(dia.avisosDoDia))
  // Igor ainda não concluiu a 1ª (prevista 08:15) às 09:00: a volta empurra 45 min.
  e(dia.andamentos.find(a => a.tecnicoId === 'igor')!.atrasoMin, 45)
})

test('passou do expediente com parada aberta: ficou para outro dia, sem projeção', () => {
  const [a1, a2, ...resto] = diaDoIgor()
  const a = andamentoDoTecnico(IGOR, DIA, [feito(a1, '08:15'), feito(a2, '09:00'), ...resto], P, relogio('17:35'))
  e(a.ritmo, 'fora_do_horario')
  ok(a.paradas.every(x => x.saidaProjetada == null))
  e(a.avisos.length, 1)
  ok(a.avisos[0].texto.startsWith('Passou das 17:30 com 3 parada(s) em aberto (4 itens): AGUAS, AGUAS, NI.'), a.avisos[0].texto)
  // às 17:20 ainda é atraso, não "ficou aberto"
  e(andamentoDoTecnico(IGOR, DIA, [feito(a1, '08:15'), feito(a2, '09:00'), ...resto], P, relogio('17:20')).ritmo, 'sem_noticia')
})

test('o dia que já passou: o relógio para no fim dele', () => {
  const a = andamentoDoTecnico(IGOR, DIA, diaDoIgor(), P, { data: '2026-12-30', min: 600 })
  e(a.ritmo, 'fora_do_horario')
})

test('saiu às 08:30 (Iniciar rota): o dia conta dali, e a saída tardia é aviso à parte', () => {
  const its = diaDoIgor()
  const a = andamentoDoTecnico(IGOR, DIA, its, P, relogio('08:40'), { saiuAs: paraMinutos('08:30') })
  e(a.saiuAs, paraMinutos('08:30')); e(a.saidaPrevista, paraMinutos('07:00'))
  // A previsão desloca 1h30 inteira: a 1ª parada fecha 09:45, a volta 13:35 (+ o almoço na rua).
  e(paraHora(a.plano.paradas[0].saida), '09:45')
  e(a.ritmo, 'no_ritmo'); e(a.atrasoMin, 0)
  ok(a.avisos.some(x => x.texto.startsWith('Saiu da base às 08:30 — 1h30 depois do previsto (07:00)')), JSON.stringify(a.avisos))
  // Saiu e não concluiu nada: não é "não saiu".
  e(andamentoDoTecnico(IGOR, DIA, its.map(x => ({ ...x, status: 'AGUARDANDO_SAIDA' as const })), P, relogio('09:00'), { saiuAs: paraMinutos('08:30') }).ritmo, 'no_ritmo')
})

test('a saída típica do técnico vale quando ele não tocou "Iniciar rota"', () => {
  const p = { ...P, saidaPorTecnico: { igor: '07:30' } }
  const a = andamentoDoTecnico(IGOR, DIA, diaDoIgor(), p, relogio('06:50'))
  e(a.saidaPrevista, paraMinutos('07:30')); e(paraHora(a.plano.paradas[0].saida), '08:45')
})

test('o dia: a saída de cada um vem dos inícios', async () => {
  const { chaveDoInicio } = await import('./nop-inicio.ts')
  const dia = andamentoDoDia(DIA, diaDoIgor(), [{ id: 'igor', nome: 'Igor', veiculo_padrao: null, ativo: true, cor: null }], P,
    new Date(as('08:40')), { inicios: new Map([[chaveDoInicio('igor', DIA), paraMinutos('08:30')]]) })
  e(dia.andamentos[0].saiuAs, paraMinutos('08:30'))
})
