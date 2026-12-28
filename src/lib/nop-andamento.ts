// NOP, fase 2: o andamento do dia ao vivo. Enquanto os técnicos concluem,
// compara a hora de cada conclusão com a prevista na montagem e projeta de novo
// a volta à base a partir de onde cada um está — a última parada concluída — e
// da hora de agora. Sem GPS: o que o sistema sabe é a hora em que o técnico
// tocou "Concluí" (`finalizado_em`), e isso basta para o ritmo.
//
// A previsão é a da fase 1 (`simular`), sobre o roteiro do dia na ordem das
// paradas. O feito no local (0035) não entra na previsão — não estava no plano
// —, mas o tempo que ele tomou aparece sozinho na hora real das conclusões.
import { regiaoDe } from './regioes.ts'
import type { Demanda, Tecnico } from './types.ts'
import { chaveDoInicio, type Inicios } from './nop-inicio.ts'
import {
  chaveDaParada, deslocamento, duracao, paradasDe, paraHora, paraMinutos, paraOTecnico, simular,
  type Aviso, type ParametrosNop, type Ponto, type Simulacao,
} from './nop.ts'

export const FUSO = 'America/Sao_Paulo'

/** A data e os minutos do dia de um instante, no relógio de quem usa (São Paulo). */
export function noRelogio(instante: string | Date, fuso = FUSO): { data: string; min: number } {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(typeof instante === 'string' ? new Date(instante) : instante)
  const v = (t: string) => partes.find(x => x.type === t)?.value ?? '00'
  return { data: `${v('year')}-${v('month')}-${v('day')}`, min: Number(v('hour')) * 60 + Number(v('minute')) }
}

export type EstadoDaParada = 'feita' | 'em_andamento' | 'a_fazer'

export interface ParadaNoAndamento {
  /** Posição no roteiro, a partir de 1. */
  n: number
  chave: string
  cliente: string
  local: string
  itens: Demanda[]
  estado: EstadoDaParada
  feitos: number
  /** Prevista na montagem. */
  chegadaPrevista: number
  saidaPrevista: number
  /** A última conclusão da parada (minutos do dia), quando há. */
  concluidaAs: number | null
  /** Concluída depois (+) ou antes (−) do previsto, em minutos. */
  desvioMin: number | null
  /** Para a que falta: quando deve terminar no ritmo de agora. */
  saidaProjetada: number | null
}

/** Como o técnico está em relação ao previsto. */
export type Ritmo = 'concluido' | 'fora_do_horario' | 'nao_saiu' | 'sem_noticia' | 'atrasado' | 'no_ritmo' | 'adiantado'
export type SituacaoAoVivo = 'ok' | 'apertado' | 'estoura'

export interface Andamento {
  tecnicoId: string
  tecnico: string
  veiculo: string | null
  /** O dia previsto: todas as paradas, da base, a partir da saída real (ou da típica). */
  plano: Simulacao
  /** A hora em que tocou "Iniciar rota", quando tocou. */
  saiuAs: number | null
  /** A saída que se esperava dele (a típica do técnico, ou a geral). */
  saidaPrevista: number
  paradas: ParadaNoAndamento[]
  paradasFeitas: number
  itensFeitos: number
  itensTotal: number
  /** Concluídos no local, fora do roteiro (0035). */
  feitosNoLocal: number
  /** Saíram do dia pelo "Não deu". */
  naoDeu: number
  ultimaConclusao: number | null
  /** Volta à base no ritmo de agora (ou a real, se acabou). */
  voltaProjetada: number
  folgaProjetada: number
  /** Volta projetada menos a da montagem: positivo é atraso. */
  atrasoMin: number
  situacao: SituacaoAoVivo
  ritmo: Ritmo
  avisos: Aviso[]
}

export interface AndamentoDoDia {
  data: string
  agora: number
  andamentos: Andamento[]
  avisosDoDia: Aviso[]
}

const FECHADOS = new Set(['FINALIZADO', 'CANCELADO'])
/** Tolerância antes de dizer "atrasado" ou "adiantado". */
const TOLERANCIA_MIN = 30
/** Quanto além da conclusão prevista da próxima parada até virar "sem notícia". */
const SEM_NOTICIA_MIN = 60
/** Passado o fim do expediente por isto, o que está aberto não se faz mais hoje. */
const DEPOIS_DO_FIM_MIN = 60

const ordenar = (a: Demanda, b: Demanda) =>
  (a.ordem_parada ?? Number.MAX_SAFE_INTEGER) - (b.ordem_parada ?? Number.MAX_SAFE_INTEGER) || a.numero - b.numero

/**
 * O andamento de um técnico.
 *  - `itens`: o roteiro dele no dia, em qualquer status (o concluído inclusive).
 *  - `noLocal`: ids lançados como feito no local (além da origem NO_LOCAL).
 *  - `naoDeu`: quantos saíram do dia pelo "Não deu".
 */
export function andamentoDoTecnico(
  tecnico: { id: string; nome: string; veiculo_padrao?: string | null },
  data: string,
  itens: Demanda[],
  p: ParametrosNop,
  agora: { data: string; min: number },
  opcoes: { noLocal?: Set<string>; naoDeu?: number; saiuAs?: number | null } = {},
): Andamento {
  const doLocal = (d: Demanda) => d.origem === 'NO_LOCAL' || !!opcoes.noLocal?.has(d.id)
  const validos = itens.filter(d => d.status !== 'CANCELADO')
  const doPlano = validos.filter(d => !doLocal(d)).sort(ordenar)
  // O dia conta a partir da saída real (Iniciar rota); sem ela, da saída típica do técnico.
  const saiuAs = opcoes.saiuAs ?? null
  const saidaPrevista = paraMinutos(paraOTecnico(p, tecnico.id).inicio)
  const pt = paraOTecnico(p, tecnico.id, saiuAs)
  const plano = simular(paradasDe(doPlano), pt)
  const fim = paraMinutos(p.fim)
  const inicio = paraMinutos(pt.inicio)
  // O dia já passou: o relógio para no fim dele. O que ainda não chegou: fica no começo.
  const relogio = agora.data > data ? 24 * 60 : agora.data < data ? 0 : agora.min

  const concluidaAs = (d: Demanda): number | null => {
    if (d.status !== 'FINALIZADO' || !d.finalizado_em) return null
    const r = noRelogio(d.finalizado_em)
    // Concluída em outro dia (fechada depois, pelo escritório): não diz nada do ritmo.
    return r.data === data ? r.min : null
  }

  // O feito no local soma o tempo na parada em que foi lançado.
  const conclusoesDoLocal = new Map<string, number[]>()
  for (const d of validos.filter(doLocal)) {
    const m = concluidaAs(d)
    if (m == null) continue
    const k = chaveDaParada(d)
    conclusoesDoLocal.set(k, [...(conclusoesDoLocal.get(k) ?? []), m])
  }

  const paradas: ParadaNoAndamento[] = plano.paradas.map(ps => {
    const feitos = ps.itens.filter(d => FECHADOS.has(d.status)).length
    const horas = [...ps.itens.map(concluidaAs), ...(conclusoesDoLocal.get(ps.chave) ?? [])].filter((x): x is number => x != null)
    const estado: EstadoDaParada = feitos === ps.itens.length ? 'feita' : feitos > 0 ? 'em_andamento' : 'a_fazer'
    const conc = horas.length ? Math.max(...horas) : null
    return {
      n: ps.n, chave: ps.chave, cliente: ps.cliente, local: ps.local, itens: ps.itens, estado, feitos,
      chegadaPrevista: ps.chegada, saidaPrevista: ps.saida,
      concluidaAs: estado === 'feita' ? conc : null,
      desvioMin: estado === 'feita' && conc != null ? conc - ps.saida : null,
      saidaProjetada: null,
    }
  })

  const todasAsConclusoes = validos.map(concluidaAs).filter((x): x is number => x != null).sort((a, b) => a - b)
  const ultimaConclusao = todasAsConclusoes.length ? todasAsConclusoes[todasAsConclusoes.length - 1] : null
  // Onde ele está: a parada da última conclusão.
  const ultimaFeita = ultimaConclusao == null ? null
    : validos.find(d => concluidaAs(d) === ultimaConclusao) ?? null
  const onde: Ponto = ultimaFeita ? regiaoDe(ultimaFeita.local) : 'BASE'
  const emAndamentoAli = ultimaFeita ? paradas.find(x => x.chave === chaveDaParada(ultimaFeita) && x.estado === 'em_andamento') : undefined

  // O almoço: um intervalo de 40 minutos ou mais entre conclusões, depois das 11h,
  // ou o relógio já passou das 13h (o tempo dele já está no relógio).
  let almocou = relogio >= 13 * 60
  for (let i = 1; i < todasAsConclusoes.length && !almocou; i++) {
    if (todasAsConclusoes[i - 1] >= 11 * 60 && todasAsConclusoes[i] - todasAsConclusoes[i - 1] >= 40) almocou = true
  }

  // O que falta, na ordem do roteiro — e a parada onde ele está vem primeiro.
  const faltam = paradas.filter(x => x.estado !== 'feita')
  const restantes = emAndamentoAli ? [emAndamentoAli, ...faltam.filter(x => x !== emAndamentoAli)] : faltam
  const abertosDe = (x: ParadaNoAndamento) => x.itens.filter(d => !FECHADOS.has(d.status))
  const reproj = simular(restantes.map(abertosDe), pt, {
    min: ultimaConclusao ?? inicio,
    de: onde,
    almocou,
    primeiraJaComecada: !!emAndamentoAli,
  })
  const concluido = restantes.length === 0
  // Passou do expediente com parada aberta: não há o que projetar — ficou para outro dia.
  const foraDoHorario = !concluido && relogio >= fim + DEPOIS_DO_FIM_MIN
  // Ele não termina a próxima antes de agora: o que estava previsto para antes empurra o resto.
  const empurrao = reproj.paradas.length ? Math.max(0, relogio - reproj.paradas[0].saida) : 0
  if (!foraDoHorario) reproj.paradas.forEach((ps, i) => { restantes[i].saidaProjetada = ps.saida + empurrao })

  // Acabou: a volta é a última conclusão mais a estrada até a base.
  const voltaProjetada = concluido
    ? (ultimaConclusao != null ? ultimaConclusao + volta(onde, p) : plano.chegadaNaBase)
    : reproj.chegadaNaBase + empurrao
  const folgaProjetada = fim - voltaProjetada
  const atrasoMin = voltaProjetada - plano.chegadaNaBase

  const emRota = validos.some(d => d.status === 'EM_DESLOCAMENTO')
  const proxima = restantes[0]
  let ritmo: Ritmo
  if (concluido) ritmo = 'concluido'
  else if (foraDoHorario) ritmo = 'fora_do_horario'
  else if (ultimaConclusao == null && !emRota && saiuAs == null && relogio >= inicio + TOLERANCIA_MIN) ritmo = 'nao_saiu'
  else if (proxima && relogio > proxima.saidaPrevista + Math.max(0, atrasoAteAqui(paradas)) + SEM_NOTICIA_MIN && relogio - (ultimaConclusao ?? inicio) > SEM_NOTICIA_MIN) ritmo = 'sem_noticia'
  else if (atrasoMin >= TOLERANCIA_MIN) ritmo = 'atrasado'
  else if (atrasoMin <= -TOLERANCIA_MIN) ritmo = 'adiantado'
  else ritmo = 'no_ritmo'

  const situacao: SituacaoAoVivo = folgaProjetada < 0 ? 'estoura' : folgaProjetada < p.folgaApertadoMin ? 'apertado' : 'ok'
  const itensFeitos = validos.filter(d => d.status === 'FINALIZADO').length
  const feitosNoLocal = validos.filter(d => doLocal(d) && d.status === 'FINALIZADO').length

  const andamento: Andamento = {
    tecnicoId: tecnico.id,
    tecnico: tecnico.nome,
    veiculo: validos.find(d => d.veiculo)?.veiculo ?? tecnico.veiculo_padrao ?? null,
    plano, paradas, saiuAs, saidaPrevista,
    paradasFeitas: paradas.filter(x => x.estado === 'feita').length,
    itensFeitos, itensTotal: doPlano.length + feitosNoLocal, feitosNoLocal, naoDeu: opcoes.naoDeu ?? 0,
    ultimaConclusao, voltaProjetada, folgaProjetada, atrasoMin, situacao, ritmo, avisos: [],
  }
  andamento.avisos = avisosDoAndamento(andamento, p, relogio)
  return andamento
}

/** O desvio da última parada feita: o atraso que ele já carrega. */
function atrasoAteAqui(paradas: ParadaNoAndamento[]): number {
  const feitas = paradas.filter(x => x.desvioMin != null && x.concluidaAs != null)
  if (!feitas.length) return 0
  return feitas.reduce((a, b) => (b.concluidaAs! > a.concluidaAs! ? b : a)).desvioMin!
}

function volta(de: Ponto, p: ParametrosNop): number {
  return de === 'BASE' ? 0 : deslocamento(de, 'BASE', p)
}

function avisosDoAndamento(a: Andamento, p: ParametrosNop, relogio: number): Aviso[] {
  const out: Aviso[] = []
  const proxima = a.paradas.find(x => x.estado !== 'feita')
  if (a.saiuAs != null && a.saiuAs - a.saidaPrevista >= 20) {
    out.push({ gravidade: 'atencao', texto: `Saiu da base às ${paraHora(a.saiuAs)} — ${duracao(a.saiuAs - a.saidaPrevista)} depois do previsto (${paraHora(a.saidaPrevista)}). A previsão do dia conta a partir da saída.` })
  }
  if (a.ritmo === 'nao_saiu') {
    out.push({ gravidade: 'atencao', texto: `Nenhuma conclusão e a rota não foi iniciada às ${paraHora(relogio)}. A 1ª parada estava prevista para terminar às ${paraHora(a.plano.paradas[0]?.saida ?? 0)}.` })
  }
  if (a.ritmo === 'sem_noticia' && proxima) {
    out.push({
      gravidade: 'atencao',
      texto: `Sem conclusão desde ${a.ultimaConclusao != null ? paraHora(a.ultimaConclusao) : 'o início do dia'}; ${proxima.cliente} estava prevista para terminar às ${paraHora(proxima.saidaPrevista)}. Vale uma ligação.`,
    })
  }
  if (a.ritmo === 'fora_do_horario') {
    const abertas = a.paradas.filter(x => x.estado !== 'feita')
    const itens = abertas.reduce((n, x) => n + x.itens.length - x.feitos, 0)
    out.push({
      gravidade: 'alerta',
      texto: `Passou das ${paraHora(paraMinutos(p.fim) + DEPOIS_DO_FIM_MIN)} com ${abertas.length} parada(s) em aberto (${itens} ${itens === 1 ? 'item' : 'itens'}): ${abertas.map(x => x.cliente).join(', ')}. Reagende o que não deu ou feche o roteiro.`,
    })
  } else if (a.ritmo !== 'concluido') {
    if (a.situacao === 'estoura') {
      const depois = a.paradas.filter(x => x.saidaProjetada != null && x.saidaProjetada > paraMinutos(p.fim))
      out.push({
        gravidade: 'alerta',
        texto: `No ritmo de agora volta às ${paraHora(a.voltaProjetada)} — ${duracao(-a.folgaProjetada)} depois das ${p.fim}.${depois.length ? ` Ficam para depois do horário: ${depois.map(x => x.cliente).join(', ')}. Avise o cliente ou reagende.` : ''}`,
      })
    } else if (a.situacao === 'apertado') {
      out.push({ gravidade: 'atencao', texto: `Apertado: no ritmo de agora volta às ${paraHora(a.voltaProjetada)}, só ${duracao(a.folgaProjetada)} de folga.` })
    }
    if (a.ritmo === 'adiantado' && a.folgaProjetada >= 120 && relogio < 14 * 60) {
      out.push({ gravidade: 'dica', texto: `Adiantado: deve voltar às ${paraHora(a.voltaProjetada)}, com ${duracao(a.folgaProjetada)} de folga — cabe mais alguma coisa hoje.` })
    }
  }
  // Fora da ordem: concluiu uma parada enquanto uma anterior continua aberta.
  const foraDeOrdem = a.paradas.find(x => x.estado === 'feita' && a.paradas.some(y => y.n < x.n && y.estado === 'a_fazer'))
  if (foraDeOrdem) {
    const pulada = a.paradas.find(y => y.n < foraDeOrdem.n && y.estado === 'a_fazer')!
    out.push({ gravidade: 'dica', texto: `Fora da ordem do roteiro: fez a parada ${foraDeOrdem.n} (${foraDeOrdem.cliente}) antes da ${pulada.n} (${pulada.cliente}).` })
  }
  if (a.feitosNoLocal) out.push({ gravidade: 'dica', texto: `Fez ${a.feitosNoLocal} a mais no local, fora do roteiro.` })
  if (a.naoDeu) out.push({ gravidade: 'dica', texto: `${a.naoDeu} ${a.naoDeu === 1 ? 'item saiu' : 'itens saíram'} do dia pelo "Não deu".` })
  return out
}

/**
 * O andamento do dia: um por técnico com roteiro naquela data.
 *  - `itensDoDia`: tudo com técnico e aquela data planejada, de qualquer status.
 *  - `naoDeu`: as demandas que saíram do dia pelo "Não deu" (`reagendado_de_*`).
 */
export function andamentoDoDia(
  data: string,
  itensDoDia: Demanda[],
  tecnicos: Tecnico[],
  p: ParametrosNop,
  agora: Date = new Date(),
  opcoes: { noLocal?: Set<string>; naoDeu?: Demanda[]; inicios?: Inicios } = {},
): AndamentoDoDia {
  const relogio = noRelogio(agora)
  const porTec = new Map<string, Demanda[]>()
  for (const d of itensDoDia) {
    if (!d.tecnico_id || d.data_planejada !== data) continue
    porTec.set(d.tecnico_id, [...(porTec.get(d.tecnico_id) ?? []), d])
  }
  const naoDeuPorTec = new Map<string, number>()
  for (const d of opcoes.naoDeu ?? []) {
    if (d.reagendado_de_data !== data || !d.reagendado_de_tecnico_id) continue
    if (!d.reagendado_em || noRelogio(d.reagendado_em).data !== data) continue
    naoDeuPorTec.set(d.reagendado_de_tecnico_id, (naoDeuPorTec.get(d.reagendado_de_tecnico_id) ?? 0) + 1)
  }
  const andamentos = [...porTec.entries()]
    .filter(([, its]) => its.some(d => d.status !== 'CANCELADO'))
    .map(([tid, its]) => {
      const t = tecnicos.find(x => x.id === tid) ?? { id: tid, nome: 'Técnico', veiculo_padrao: null }
      return andamentoDoTecnico(t, data, its, p, relogio, {
        noLocal: opcoes.noLocal, naoDeu: naoDeuPorTec.get(tid), saiuAs: opcoes.inicios?.get(chaveDoInicio(tid, data)) ?? null,
      })
    })
    .sort((a, b) => a.tecnico.localeCompare(b.tecnico, 'pt-BR'))

  // Quem estoura e quem tem folga: a dupla que o PCM precisa ver junta.
  const avisosDoDia: Aviso[] = []
  const folgados = andamentos.filter(a => a.ritmo !== 'concluido' && a.folgaProjetada >= 90)
  const livresJa = andamentos.filter(a => a.ritmo === 'concluido' && a.voltaProjetada < paraMinutos(p.fim) - 90)
  for (const a of andamentos.filter(x => x.situacao === 'estoura' && x.ritmo !== 'concluido' && x.ritmo !== 'fora_do_horario')) {
    const quem = [
      ...folgados.filter(x => x !== a).map(x => `${x.tecnico} (volta às ${paraHora(x.voltaProjetada)})`),
      ...livresJa.map(x => `${x.tecnico} (já terminou)`),
    ]
    if (quem.length) {
      avisosDoDia.push({ gravidade: 'atencao', texto: `${a.tecnico} não fecha o dia; tem folga: ${quem.join(', ')}. Uma parada que não depende de carga pode passar para um deles.` })
    }
  }
  return { data, agora: relogio.data === data ? relogio.min : relogio.data > data ? 24 * 60 : 0, andamentos, avisosDoDia }
}

