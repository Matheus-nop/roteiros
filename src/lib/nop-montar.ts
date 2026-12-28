// NOP — o modo automático: monta o dia.
//
// Pega o que está a roteirizar sem técnico (ou sem data) e distribui entre os
// técnicos que trabalham no dia, parada por parada:
//
//   1. a ordem: CRÍTICA e URGENTE primeiro, depois a mais antiga;
//   2. para cada técnico, onde a parada entra no dia dele com menos tempo a
//      mais (sem mexer na ordem do que o PCM já pôs), e se o dia ainda fecha;
//   3. entre os que cabem, o de menor custo: o tempo a mais no dia MENOS a
//      afinidade (a área dele, o cliente dele — `nop-areas.ts`), na mesma moeda;
//   4. o que não cabe em ninguém fica de fora, com o motivo.
//
// Nada aqui grava: a tela mostra a proposta, o PCM troca o que quiser
// (`forcar`, `veiculos`) e a conta roda de novo; só o "Aplicar" escreve.
import { afinidade, type Areas } from './nop-areas.ts'
import {
  chaveDaParada, duracao, melhorOrdem, paradasDe, paraHora, paraOTecnico, simular,
  type Aviso, type ParametrosNop, type Simulacao,
} from './nop.ts'
import type { Demanda, Prioridade, Tecnico } from './types.ts'

/** O que o modo automático pode distribuir. */
export const STATUS_QUE_SE_MONTA = ['AGUARDANDO_ROTEIRIZACAO', 'PLANEJADO'] as const
const ENCERRADOS = new Set(['FINALIZADO', 'CANCELADO'])

/**
 * Do conjunto das demandas: as que o NOP distribui no dia (a roteirizar, sem
 * técnico ou sem data, e não marcadas para depois) e as que já estão no dia
 * com técnico, que ele respeita como estão.
 */
export function separarParaMontar(demandas: Demanda[], data: string): { candidatas: Demanda[]; jaNoDia: Demanda[] } {
  const candidatas: Demanda[] = []
  const jaNoDia: Demanda[] = []
  for (const d of demandas) {
    if (ENCERRADOS.has(d.status)) continue
    // O roteirizado sem técnico ou sem data não está em roteiro nenhum: tirado da rota pelo
    // caminho de antes, que não o devolvia ao planejamento. O NOP o distribui como os outros.
    const aMontar = (STATUS_QUE_SE_MONTA as readonly string[]).includes(d.status) || d.status === 'ROTEIRIZADO'
    if (aMontar && (!d.tecnico_id || !d.data_planejada) && (!d.data_planejada || d.data_planejada <= data)) candidatas.push(d)
    else if (d.data_planejada === data && d.tecnico_id) jaNoDia.push(d)
  }
  return { candidatas, jaNoDia }
}

const PESO_PRIORIDADE: Record<Prioridade, number> = { 'CRÍTICA': 3, URGENTE: 2, ALTA: 1, NORMAL: 0 }

/** Desde quando a parada espera: a reagendada pelo dia em que virou pendência, as outras pela abertura. */
function esperaDesde(ps: Demanda[]): string {
  return ps.map(d => d.pendente_desde ?? d.data_abertura ?? d.created_at ?? '').filter(Boolean).sort()[0] ?? '9999'
}

export interface ParadaMontada {
  chave: string
  itens: Demanda[]
  /** Entrou agora, pelo NOP (ou pela troca do PCM). As outras já estavam no dia. */
  nova: boolean
  /** O PCM escolheu o técnico dela na proposta. */
  forcada: boolean
  porque: string[]
  contra: string[]
  /** Minutos a mais no dia dele por causa dela. */
  aMaisMin: number
}

export interface DiaMontado {
  tecnicoId: string
  tecnico: string
  veiculo: string | null
  saida: string
  paradas: ParadaMontada[]
  sim: Simulacao
  /** Itens que entraram agora. */
  novos: number
}

export interface Sobra {
  chave: string
  itens: Demanda[]
  motivo: string
  /** O PCM tirou da proposta. */
  tirada: boolean
}

export interface Montagem {
  data: string
  dias: DiaMontado[]
  sobras: Sobra[]
  avisos: Aviso[]
  /** Itens distribuídos agora. */
  distribuidos: number
}

export interface PedidoDeMontagem {
  data: string
  candidatas: Demanda[]
  jaNoDia: Demanda[]
  /** Quem trabalha no dia. */
  tecnicos: Tecnico[]
  /** Todos, para dar nome a quem está fora do dia. */
  todosOsTecnicos?: Tecnico[]
  p: ParametrosNop
  areas: Areas
  /** O que o PCM trocou na proposta: chave da parada → técnico, ou null para deixar de fora. */
  forcar?: Map<string, string | null>
  /** O veículo que o PCM escolheu para cada técnico. */
  veiculos?: Record<string, string | null>
}

interface Estado {
  t: Tecnico
  pt: ParametrosNop
  paradas: Demanda[][]
  meta: Map<string, ParadaMontada>
  sim: Simulacao
  tinhaDoPCM: boolean
}

/** O melhor lugar para a parada no dia: sem mexer na ordem do que já está. */
function melhorEncaixe(e: Estado, ps: Demanda[]): { ordem: Demanda[][]; sim: Simulacao } {
  let melhor: { ordem: Demanda[][]; sim: Simulacao } | null = null
  for (let i = 0; i <= e.paradas.length; i++) {
    const ordem = [...e.paradas.slice(0, i), ps, ...e.paradas.slice(i)]
    const sim = simular(ordem, e.pt)
    if (!melhor || sim.chegadaNaBase < melhor.sim.chegadaNaBase) melhor = { ordem, sim }
  }
  return melhor!
}

const nomeDe = (ps: Demanda[]) => `${ps[0].cliente_nome ?? '—'} (${ps[0].local ?? 'sem local'})`

export function montarDia(pedido: PedidoDeMontagem): Montagem {
  const { data, candidatas, jaNoDia, tecnicos, p, areas } = pedido
  const forcar = pedido.forcar ?? new Map<string, string | null>()
  const estados = new Map<string, Estado>()
  const ordenar = (a: Demanda, b: Demanda) =>
    (a.ordem_parada ?? Number.MAX_SAFE_INTEGER) - (b.ordem_parada ?? Number.MAX_SAFE_INTEGER) || a.numero - b.numero
  for (const t of tecnicos) {
    const pt = paraOTecnico(p, t.id)
    const deles = jaNoDia.filter(d => d.tecnico_id === t.id).sort(ordenar)
    const paradas = paradasDe(deles)
    const meta = new Map<string, ParadaMontada>()
    for (const ps of paradas) {
      meta.set(chaveDaParada(ps[0]), { chave: chaveDaParada(ps[0]), itens: ps, nova: false, forcada: false, porque: ['já estava no dia dele'], contra: [], aMaisMin: 0 })
    }
    estados.set(t.id, { t, pt, paradas, meta, sim: simular(paradas, pt), tinhaDoPCM: paradas.length > 0 })
  }

  // As paradas a distribuir: cliente + local, como o Pré-roteiro junta.
  const grupos = new Map<string, Demanda[]>()
  for (const d of candidatas) {
    const k = chaveDaParada(d)
    grupos.set(k, [...(grupos.get(k) ?? []), d])
  }
  const fila = [...grupos.entries()].sort(([ka, a], [kb, b]) => {
    const fa = forcar.has(ka) ? 1 : 0
    const fb = forcar.has(kb) ? 1 : 0
    const pa = Math.max(...a.map(d => PESO_PRIORIDADE[d.prioridade ?? 'NORMAL'] ?? 0))
    const pb = Math.max(...b.map(d => PESO_PRIORIDADE[d.prioridade ?? 'NORMAL'] ?? 0))
    return fb - fa || pb - pa || esperaDesde(a).localeCompare(esperaDesde(b)) || ka.localeCompare(kb)
  })

  const sobras: Sobra[] = []
  const nomeTec = (id: string) => [...tecnicos, ...(pedido.todosOsTecnicos ?? [])].find(t => t.id === id)?.nome ?? 'técnico marcado nela'
  let distribuidos = 0

  for (const [chave, ps] of fila) {
    const escolha = forcar.get(chave)
    if (escolha === null) {
      sobras.push({ chave, itens: ps, motivo: 'Tirada por você da proposta.', tirada: true })
      continue
    }
    const forcada = escolha !== undefined && estados.has(escolha)
    // A demanda que já tem técnico (sem data): é dele, ou fica de fora.
    const dono = ps.find(d => d.tecnico_id)?.tecnico_id ?? null
    if (!forcada && dono && !estados.has(dono)) {
      sobras.push({ chave, itens: ps, motivo: `Já é do ${nomeTec(dono)}${tecnicos.some(t => t.id === dono) ? '' : ', que não trabalha neste dia'}.`, tirada: false })
      continue
    }
    // Quem já vai a este local no dia: a parada vai junto.
    const quemJaVai = [...estados.values()].find(e => e.meta.has(chave))
    const opcoes = forcada ? [estados.get(escolha!)!]
      : dono ? [estados.get(dono)!]
      : quemJaVai ? [quemJaVai, ...[...estados.values()].filter(e => e !== quemJaVai)]
      : [...estados.values()]

    let melhor: { e: Estado; ordem: Demanda[][]; sim: Simulacao; custo: number; aMais: number; porque: string[]; contra: string[] } | null = null
    for (const e of opcoes) {
      const enc = e === quemJaVai
        ? (() => { const ordem = e.paradas.map(x => (chaveDaParada(x[0]) === chave ? [...x, ...ps] : x)); return { ordem, sim: simular(ordem, e.pt) } })()
        : melhorEncaixe(e, ps)
      if (enc.sim.folgaMin < 0 && !forcada) continue
      const aMais = enc.sim.chegadaNaBase - e.sim.chegadaNaBase
      const af = afinidade(areas, p, e.t.id, ps)
      const porque = [...af.porque]
      if (e === quemJaVai) porque.unshift('ele já vai a este local no dia')
      if (dono) porque.unshift('a demanda já era dele')
      if (forcada) porque.unshift('você escolheu')
      const custo = aMais - af.pontos - (e === quemJaVai ? 200 : 0) + (enc.sim.situacao === 'apertado' ? 30 : 0)
      if (!melhor || custo < melhor.custo) melhor = { e, ordem: enc.ordem, sim: enc.sim, custo, aMais, porque, contra: af.contra }
    }

    if (!melhor) {
      const sozinha = tecnicos.every(t => simular([ps], paraOTecnico(p, t.id)).folgaMin < 0)
      sobras.push({
        chave, itens: ps, tirada: false,
        motivo: dono ? `É do ${nomeTec(dono)}, e não cabe no dia dele.`
          : sozinha ? `Sozinha não cabe num dia: ${ps.length} itens, ${duracao(simular([ps], p).atendimentoMin)} de serviço. Divida em dois dias ou dois técnicos.`
          : 'Não cabe no dia de ninguém: os técnicos do dia já estão cheios.',
      })
      continue
    }
    const { e } = melhor
    melhor.porque.push(`+${duracao(melhor.aMais)} no dia dele`)
    const ja = e.meta.get(chave)
    e.meta.set(chave, {
      chave, itens: ja ? [...ja.itens, ...ps] : ps, nova: !ja || ja.nova, forcada: forcada || !!ja?.forcada,
      porque: melhor.porque, contra: melhor.contra, aMaisMin: melhor.aMais,
    })
    e.paradas = melhor.ordem
    e.sim = melhor.sim
    distribuidos += ps.length
  }

  // Quem só tem paradas do NOP: a ordem que anda menos (no dia montado pelo PCM, a ordem dele manda).
  for (const e of estados.values()) {
    if (e.tinhaDoPCM || e.paradas.length < 3) continue
    const nova = melhorOrdem(e.paradas, e.pt)
    const sim = simular(nova, e.pt)
    if (sim.chegadaNaBase < e.sim.chegadaNaBase) { e.paradas = nova; e.sim = sim }
  }

  const dias: DiaMontado[] = [...estados.values()].map(e => {
    const veiculo = pedido.veiculos && e.t.id in pedido.veiculos ? pedido.veiculos[e.t.id]
      : jaNoDia.find(d => d.tecnico_id === e.t.id && d.veiculo)?.veiculo ?? e.t.veiculo_padrao
    const paradas = e.paradas.map(ps => {
      const m = e.meta.get(chaveDaParada(ps[0]))!
      return { ...m, itens: ps }
    })
    return {
      tecnicoId: e.t.id, tecnico: e.t.nome, veiculo, saida: e.pt.inicio, paradas, sim: e.sim,
      novos: paradas.filter(x => x.nova).reduce((s, x) => s + x.itens.filter(d => candidatas.includes(d)).length, 0),
    }
  }).sort((a, b) => a.tecnico.localeCompare(b.tecnico, 'pt-BR'))

  const avisos: Aviso[] = []
  const porVeiculo = new Map<string, string[]>()
  for (const d of dias) if (d.veiculo && d.paradas.length) porVeiculo.set(d.veiculo, [...(porVeiculo.get(d.veiculo) ?? []), d.tecnico])
  for (const [v, quem] of porVeiculo) if (quem.length > 1) avisos.push({ gravidade: 'alerta', texto: `O veículo ${v} ficou com ${quem.join(' e ')}. Troque o de um deles.` })
  for (const d of dias) {
    if (d.paradas.length && !d.veiculo) avisos.push({ gravidade: 'atencao', texto: `${d.tecnico} está sem veículo.` })
    if (d.sim.situacao === 'estoura') avisos.push({ gravidade: 'alerta', texto: `${d.tecnico} volta às ${paraHora(d.sim.chegadaNaBase)}, depois das ${p.fim} (pelo que você escolheu).` })
  }
  const foraDeArea = dias.flatMap(d => d.paradas.filter(x => x.nova && x.contra.length).map(x => `${nomeDe(x.itens)} com ${d.tecnico}: ${x.contra.join('; ')}`))
  for (const t of foraDeArea) avisos.push({ gravidade: 'dica', texto: t })

  return { data, dias, sobras, avisos, distribuidos }
}
