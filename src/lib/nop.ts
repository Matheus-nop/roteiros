// NOP — o avaliador do roteiro (fase 1: na montagem).
//
// Pega o roteiro de cada técnico num dia e simula: sai da base em Nova Iguaçu
// às 7:00, anda até a primeira parada, atende, anda até a próxima, almoça uma
// hora quando passa do meio-dia e volta para a base. Se a volta passa das
// 16:30, o roteiro não cabe; se fica perto, está apertado. E diz POR QUÊ, com
// os números à vista: nenhuma conta aqui é caixa-preta.
//
// O que ele NÃO sabe, e por isso estima:
//   - o tempo de atendimento: um tanto por equipamento, pelo tipo da demanda
//     (manutenção 15 min, troca 30…), mais um tanto por parada (estacionar,
//     achar o responsável, assinar). Os números são parâmetros, ajustáveis na
//     tela (`nop_parametros`, 0034); a fase 3 aprende com o histórico;
//   - o deslocamento: o local é texto livre, sem coordenada. O que o sistema já
//     lê é a REGIÃO (`regiaoDe`). Cada região tem um ponto de referência, e o
//     tempo sai da distância entre os pontos — em linha reta, vezes o desvio
//     das ruas, na velocidade da cidade nos primeiros quilômetros e na da
//     estrada depois. Dentro da mesma região, um tempo fixo.
//
// Tudo aqui é conta pura: a tela chama, mostra e — quando a pessoa aceita —
// aplica pelas ações que o Pré-roteiro já tem (reordenar, atribuir).
import { regiaoDe, REGIAO_LABEL, type Regiao } from './regioes.ts'
import { chaveParada } from './format.ts'
import type { Demanda, Tecnico, Tipo } from './types.ts'

/* ── Parâmetros ─────────────────────────────────────────────── */

export interface ParametrosNop {
  /** "07:00" */
  inicio: string
  /** "16:30" — a volta à base tem de caber até aqui. */
  fim: string
  almocoMin: number
  /** Estacionar, achar o responsável, assinar: uma vez por parada. */
  porParadaMin: number
  /** Entre duas paradas da mesma região. */
  mesmaRegiaoMin: number
  /** km/h nos primeiros quilômetros de cada trecho (cidade). */
  velocidadeCidade: number
  /** km/h no que passa disso (estrada). */
  velocidadeEstrada: number
  /** Minutos por equipamento, pelo tipo da demanda. */
  porTipo: Record<Tipo, number>
  /** O acessório que vai junto da máquina da mesma OS (ponteiro, talhadeira). */
  acessorioMin: number
  /** Folga abaixo disto é "apertado". */
  folgaApertadoMin: number
  /** A hora em que cada técnico costuma sair da base ("07:50"), pelo id; sem ela, vale `inicio`. */
  saidaPorTecnico: Record<string, string>
  /** As regiões que o PCM fixou para cada técnico, pelo id. Valem mais que o histórico na montagem automática. */
  areasFixas: Record<string, Regiao[]>
}

export const PARAMETROS_PADRAO: ParametrosNop = {
  inicio: '07:00',
  fim: '16:30',
  almocoMin: 60,
  porParadaMin: 10,
  mesmaRegiaoMin: 20,
  velocidadeCidade: 30,
  velocidadeEstrada: 60,
  porTipo: {
    'MANUTENÇÃO': 15,
    ENTREGA: 15,
    LOCACAO: 15,
    RETORNO: 15,
    'RETORNO AO CLIENTE': 15,
    RETIRADA: 15,
    'DEVOLUÇÃO': 15,
    'RETIRADA PARA ORÇAMENTO': 15,
    TROCA: 30,
    TREINAMENTO: 60,
    ASSINATURA: 10,
    'SOMENTE ASSINATURA': 10,
    'IDENTIFICAÇÃO': 10,
  },
  acessorioMin: 2,
  folgaApertadoMin: 30,
  saidaPorTecnico: {},
  areasFixas: {},
}

/** Junta o que veio do banco com o padrão: campo que falta ou não é número fica o padrão. */
export function parametrosCompletos(p: Partial<ParametrosNop> | null | undefined): ParametrosNop {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d)
  const hora = (v: unknown, d: string) => (typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v) ? v : d)
  const base = PARAMETROS_PADRAO
  const porTipo = { ...base.porTipo }
  for (const t of Object.keys(porTipo) as Tipo[]) porTipo[t] = num(p?.porTipo?.[t], base.porTipo[t])
  return {
    inicio: hora(p?.inicio, base.inicio),
    fim: hora(p?.fim, base.fim),
    almocoMin: num(p?.almocoMin, base.almocoMin),
    porParadaMin: num(p?.porParadaMin, base.porParadaMin),
    mesmaRegiaoMin: num(p?.mesmaRegiaoMin, base.mesmaRegiaoMin),
    velocidadeCidade: Math.max(5, num(p?.velocidadeCidade, base.velocidadeCidade)),
    velocidadeEstrada: Math.max(5, num(p?.velocidadeEstrada, base.velocidadeEstrada)),
    porTipo,
    acessorioMin: num(p?.acessorioMin, base.acessorioMin),
    folgaApertadoMin: num(p?.folgaApertadoMin, base.folgaApertadoMin),
    saidaPorTecnico: Object.fromEntries(
      Object.entries(p?.saidaPorTecnico ?? {}).filter(([, v]) => typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v)),
    ),
    areasFixas: Object.fromEntries(
      Object.entries(p?.areasFixas ?? {})
        .map(([k, v]) => [k, Array.isArray(v) ? v.filter(r => r in PONTO_DA_REGIAO && r !== 'OUTRAS') : []] as const)
        .filter(([, v]) => v.length),
    ) as Record<string, Regiao[]>,
  }
}

/** Os parâmetros do dia de um técnico: a saída dele no lugar da geral. */
export function paraOTecnico(p: ParametrosNop, tecnicoId: string | null | undefined, saiuAs?: number | null): ParametrosNop {
  if (saiuAs != null) return { ...p, inicio: paraHora(saiuAs) }
  const dele = tecnicoId ? p.saidaPorTecnico[tecnicoId] : undefined
  return dele ? { ...p, inicio: dele } : p
}

/* ── Horas ──────────────────────────────────────────────────── */

export const paraMinutos = (h: string) => {
  const [a, b] = h.split(':').map(Number)
  return a * 60 + b
}
export const paraHora = (min: number) => {
  const m = Math.round(min)
  const h = Math.floor(m / 60)
  return `${String(h).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`
}
/** "3h40", "45 min" */
export const duracao = (min: number) => {
  const m = Math.round(Math.abs(min))
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`
}

/* ── Deslocamento ───────────────────────────────────────────── */

/** A base: Nova Iguaçu. Toda rota sai e volta daqui. */
export const BASE = { nome: 'Base · Nova Iguaçu', lat: -22.759, lng: -43.451 }

/**
 * O ponto de referência de cada região — o "meio" de onde a equipe costuma ir
 * nela. Aproximado de propósito: o local é texto livre, e a precisão que
 * importa é a de "Leste é longe, Zona Norte é perto".
 */
export const PONTO_DA_REGIAO: Record<Regiao, { lat: number; lng: number } | null> = {
  BAIXADA: { lat: -22.765, lng: -43.36 },
  ZONA_NORTE: { lat: -22.85, lng: -43.3 },
  ZONA_OESTE: { lat: -22.93, lng: -43.48 },
  ZONA_SUL: { lat: -22.97, lng: -43.2 },
  CENTRO: { lat: -22.905, lng: -43.18 },
  LESTE: { lat: -22.85, lng: -43.04 },
  COSTA_VERDE: { lat: -22.9, lng: -43.95 },
  SERRANA: { lat: -22.5, lng: -43.18 },
  LAGOS: { lat: -22.88, lng: -42.02 },
  SUL_FLUMINENSE: { lat: -22.52, lng: -44.1 },
  NORTE_FLUMINENSE: { lat: -22.0, lng: -41.6 },
  OUTRAS: null,
}

/** As ruas não vão em linha reta: o trecho real é ~35% maior. */
const DESVIO_DAS_RUAS = 1.35
/** Os primeiros quilômetros de cada trecho andam na velocidade da cidade. */
const KM_NA_CIDADE = 25

function kmEntre(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (g: number) => (g * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h)) * DESVIO_DAS_RUAS
}

function minutosDeEstrada(km: number, p: ParametrosNop): number {
  const cidade = Math.min(km, KM_NA_CIDADE)
  const estrada = Math.max(0, km - KM_NA_CIDADE)
  return (cidade / p.velocidadeCidade) * 60 + (estrada / p.velocidadeEstrada) * 60
}

export type Ponto = Regiao | 'BASE'

/** Minutos de um ponto a outro. Mesma região: o tempo fixo. Região desconhecida: o dobro dele. */
export function deslocamento(de: Ponto, para: Ponto, p: ParametrosNop): number {
  if (de === para && de !== 'BASE') return p.mesmaRegiaoMin
  if (de === 'BASE' && para === 'BASE') return 0
  const a = de === 'BASE' ? BASE : PONTO_DA_REGIAO[de]
  const b = para === 'BASE' ? BASE : PONTO_DA_REGIAO[para]
  if (!a || !b) return p.mesmaRegiaoMin * 2
  return Math.max(p.mesmaRegiaoMin, Math.round(minutosDeEstrada(kmEntre(a, b), p)))
}

/* ── O roteiro ──────────────────────────────────────────────── */

/** A parada como o Pré-roteiro a junta: cliente + local (a mesma chave da tela). */
export const chaveDaParada = (d: Demanda) => chaveParada(d)

/** Minutos de atendimento de uma parada: cada equipamento pelo seu tipo, o acessório da mesma OS quase nada. */
export function atendimento(itens: Demanda[], p: ParametrosNop): number {
  const osComMaquina = new Set(itens.filter(d => d.patrimonio).map(d => (d.om ?? '').trim()).filter(Boolean))
  let min = p.porParadaMin
  for (const d of itens) {
    const acessorio = !d.patrimonio && !!d.om && osComMaquina.has(d.om.trim())
    min += acessorio ? p.acessorioMin : (p.porTipo[d.tipo] ?? 15)
  }
  return min
}

export interface ParadaSimulada {
  /** Posição na rota, a partir de 1. */
  n: number
  chave: string
  cliente: string
  local: string
  regiao: Regiao
  itens: Demanda[]
  /** Minutos até aqui, a partir da parada anterior (ou da base). */
  deslocamentoMin: number
  atendimentoMin: number
  /** Minutos do dia (desde 0:00). */
  chegada: number
  saida: number
  /** O almoço entrou ANTES desta parada. */
  almocoAntes: boolean
}

export type Situacao = 'ok' | 'apertado' | 'estoura'

export interface Simulacao {
  paradas: ParadaSimulada[]
  voltaMin: number
  chegadaNaBase: number
  folgaMin: number
  situacao: Situacao
  atendimentoMin: number
  deslocamentoMin: number
  almocoMin: number
}

/** Junta as demandas em paradas, na ordem em que vieram (a do roteiro). */
export function paradasDe(itens: Demanda[]): Demanda[][] {
  const m = new Map<string, Demanda[]>()
  for (const d of itens) {
    const k = chaveDaParada(d)
    const l = m.get(k)
    if (l) l.push(d)
    else m.set(k, [d])
  }
  return [...m.values()]
}

/** De onde a simulação parte: por padrão, da base no início do expediente. */
export interface PontoDePartida {
  /** Minutos do dia. */
  min: number
  de: Ponto
  almocou: boolean
  /** A primeira parada já foi começada ali: sem deslocamento nem o tempo fixo de chegar. */
  primeiraJaComecada?: boolean
}

/** O dia simulado de um roteiro, com as paradas na ordem dada. */
export function simular(paradas: Demanda[][], p: ParametrosNop, partida?: PontoDePartida): Simulacao {
  const meioDia = 12 * 60
  let t = partida?.min ?? paraMinutos(p.inicio)
  let onde: Ponto = partida?.de ?? 'BASE'
  let almocou = partida?.almocou ?? false
  let atend = 0
  let desloc = 0
  const out: ParadaSimulada[] = []
  paradas.forEach((itens, i) => {
    const d0 = itens[0]
    const regiao = regiaoDe(d0.local)
    let almocoAntes = false
    // O almoço entra entre duas paradas, quando o relógio já passou do meio-dia.
    if (!almocou && t >= meioDia && (i > 0 || (partida && !partida.primeiraJaComecada))) {
      t += p.almocoMin
      almocou = true
      almocoAntes = true
    }
    const jaAli = i === 0 && !!partida?.primeiraJaComecada
    const ida = jaAli ? 0 : deslocamento(onde, regiao, p)
    t += ida
    desloc += ida
    const chegada = t
    const a = jaAli ? Math.max(0, atendimento(itens, p) - p.porParadaMin) : atendimento(itens, p)
    t += a
    atend += a
    out.push({
      n: i + 1,
      chave: chaveDaParada(d0),
      cliente: d0.cliente_nome ?? '—',
      local: d0.local ?? '—',
      regiao,
      itens,
      deslocamentoMin: ida,
      atendimentoMin: a,
      chegada,
      saida: t,
      almocoAntes,
    })
    onde = regiao
  })
  const volta = paradas.length ? deslocamento(onde, 'BASE', p) : 0
  // Quem não almoçou entre paradas: se ainda está na rua depois das 13h, almoça
  // antes de voltar; se volta antes, almoça na base e isso não pesa na rota.
  if (!almocou && paradas.length && t + volta > meioDia + 60) {
    t += p.almocoMin
    almocou = true
  }
  t += volta
  desloc += volta
  const folga = paraMinutos(p.fim) - t
  return {
    paradas: out,
    voltaMin: volta,
    chegadaNaBase: t,
    folgaMin: folga,
    situacao: !paradas.length ? 'ok' : folga < 0 ? 'estoura' : folga < p.folgaApertadoMin ? 'apertado' : 'ok',
    atendimentoMin: atend,
    deslocamentoMin: desloc,
    almocoMin: almocou ? p.almocoMin : 0,
  }
}

/* ── A melhor ordem ─────────────────────────────────────────── */

/** Minutos só de estrada numa ordem (base → paradas → base). */
function estradaDaOrdem(regioes: Ponto[], p: ParametrosNop): number {
  let total = 0
  let onde: Ponto = 'BASE'
  for (const r of regioes) {
    total += deslocamento(onde, r, p)
    onde = r
  }
  return total + deslocamento(onde, 'BASE', p)
}

/**
 * A ordem das paradas que anda menos. Até 8 paradas, todas as ordens (8! =
 * 40 mil, instantâneo); acima disso, a mais perto primeiro. Paradas da mesma
 * região ficam na ordem em que estavam — o PCM pode ter motivo (horário do
 * cliente) que o NOP não conhece.
 */
export function melhorOrdem(paradas: Demanda[][], p: ParametrosNop): Demanda[][] {
  const n = paradas.length
  if (n < 3) return paradas
  const reg = paradas.map(ps => regiaoDe(ps[0].local) as Ponto)
  const custo = (ordem: number[]) => estradaDaOrdem(ordem.map(i => reg[i]), p)
  let melhor = paradas.map((_, i) => i)
  let melhorCusto = custo(melhor)
  if (n <= 8) {
    const usado = new Array(n).fill(false)
    const atual: number[] = []
    const percorrer = () => {
      if (atual.length === n) {
        const c = custo(atual)
        if (c < melhorCusto - 0.5) {
          melhorCusto = c
          melhor = [...atual]
        }
        return
      }
      for (let i = 0; i < n; i++) {
        if (usado[i]) continue
        // Mesma região: mantém a ordem relativa de antes (não troca dois iguais).
        if (atual.length && reg[atual[atual.length - 1]] === reg[i] && atual[atual.length - 1] > i) continue
        usado[i] = true
        atual.push(i)
        percorrer()
        atual.pop()
        usado[i] = false
      }
    }
    percorrer()
  } else {
    const resto = new Set(paradas.map((_, i) => i))
    const ordem: number[] = []
    let onde: Ponto = 'BASE'
    while (resto.size) {
      let escolhido = -1
      let menor = Infinity
      for (const i of resto) {
        const c = deslocamento(onde, reg[i], p)
        if (c < menor) {
          menor = c
          escolhido = i
        }
      }
      ordem.push(escolhido)
      resto.delete(escolhido)
      onde = reg[escolhido]
    }
    if (custo(ordem) < melhorCusto - 0.5) melhor = ordem
  }
  return melhor.map(i => paradas[i])
}

/* ── A avaliação do dia ─────────────────────────────────────── */

export type Gravidade = 'alerta' | 'atencao' | 'dica'

export interface Aviso {
  gravidade: Gravidade
  texto: string
}

/** O que o NOP propõe e a tela pode aplicar com um toque. */
export type Sugestao =
  | { tipo: 'reordenar'; tecnicoId: string; texto: string; ganhoMin: number; novaOrdem: Demanda[][] }
  | {
      tipo: 'mover'
      texto: string
      deTecnicoId: string
      paraTecnicoId: string
      /** O veículo de quem recebe (o padrão dele, ou o que ele já usa no dia). */
      paraVeiculo: string | null
      itens: Demanda[]
      /** A rota de quem recebe, já com a parada no melhor lugar. */
      novaOrdemDoOutro: Demanda[][]
      /** Já separada ou já saiu: mostra, mas não aplica sozinho. */
      aplicavel: boolean
      motivoSemAplicar?: string
    }
  | { tipo: 'dividir'; tecnicoId: string; texto: string }

export interface RoteiroAvaliado {
  tecnicoId: string
  tecnico: string
  veiculo: string | null
  itens: Demanda[]
  sim: Simulacao
  avisos: Aviso[]
  /** A hora de sair da base que o NOP usou: a do técnico, ou a geral. */
  saida: string
}

export interface AvaliacaoDoDia {
  data: string
  roteiros: RoteiroAvaliado[]
  /** Técnicos ativos sem nada no dia. */
  livres: Tecnico[]
  avisosDoDia: Aviso[]
  sugestoes: Sugestao[]
}

const DIAS_DE_ATRASO = 3

function diasDesde(ts: string | null | undefined, hoje: Date): number | null {
  if (!ts) return null
  const d = Math.floor((hoje.getTime() - new Date(ts).getTime()) / 86_400_000)
  return d < 0 ? 0 : d
}

const nomeDaParada = (ps: Demanda[]) => `${ps[0].cliente_nome ?? '—'} (${ps[0].local ?? 'sem local'})`
const itensTxt = (n: number) => `${n} ${n === 1 ? 'item' : 'itens'}`

function avisosDoRoteiro(r: { itens: Demanda[]; veiculo: string | null; sim: Simulacao }, p: ParametrosNop, hoje: Date): Aviso[] {
  const out: Aviso[] = []
  const { sim } = r
  if (sim.situacao === 'estoura') {
    out.push({ gravidade: 'alerta', texto: `Volta à base às ${paraHora(sim.chegadaNaBase)} — ${duracao(-sim.folgaMin)} depois das ${p.fim}.` })
  } else if (sim.situacao === 'apertado') {
    out.push({ gravidade: 'atencao', texto: `Apertado: volta às ${paraHora(sim.chegadaNaBase)}, só ${duracao(sim.folgaMin)} de folga.` })
  }
  // A reagendada antiga que cairia depois do horário: vai se arrastar mais um dia.
  for (const ps of sim.paradas) {
    if (ps.saida <= paraMinutos(p.fim)) continue
    const velhas = ps.itens.filter(d => (diasDesde(d.pendente_desde, hoje) ?? 0) >= DIAS_DE_ATRASO)
    if (velhas.length) {
      const dias = Math.max(...velhas.map(d => diasDesde(d.pendente_desde, hoje) ?? 0))
      // Antecipar só ajuda se antes dela há parada que pode esperar (sem reagendada antiga).
      const daPraAntecipar = sim.paradas.some(
        x => x.n < ps.n && !x.itens.some(d => (diasDesde(d.pendente_desde, hoje) ?? 0) >= DIAS_DE_ATRASO),
      )
      out.push({
        gravidade: 'alerta',
        texto: `Parada ${ps.n}, ${ps.cliente}: ${itensTxt(velhas.length)} reagendado(s) há até ${dias} dias, e ela termina depois das ${p.fim} — vai se arrastar mais um dia.${daPraAntecipar ? ' Ponha-a mais cedo na rota.' : ''}`,
      })
    }
  }
  // Volta a uma região que já tinha deixado: ida e volta à toa.
  const seq = sim.paradas.map(x => x.regiao)
  const vistas = new Set<Regiao>()
  for (let i = 0; i < seq.length; i++) {
    if (i > 0 && seq[i] !== seq[i - 1] && vistas.has(seq[i])) {
      out.push({ gravidade: 'atencao', texto: `Volta a ${REGIAO_LABEL[seq[i]]} depois de sair dela (parada ${i + 1}): zigue-zague.` })
      break
    }
    vistas.add(seq[i])
  }
  const semRegiao = sim.paradas.filter(x => x.regiao === 'OUTRAS')
  if (semRegiao.length) {
    out.push({
      gravidade: 'dica',
      texto: `Local sem região reconhecida (${semRegiao.map(x => x.local).join(', ')}): o deslocamento até lá é um chute de ${duracao(p.mesmaRegiaoMin * 2)}.`,
    })
  }
  if (!r.veiculo) out.push({ gravidade: 'atencao', texto: 'Sem veículo definido.' })
  return out
}

/**
 * A avaliação do dia: cada roteiro simulado, o que está fora do lugar, e o que
 * dá para fazer — reordenar, passar uma parada para quem tem folga, ou dividir
 * a parada grande demais.
 */
export function avaliarDia(
  data: string,
  demandasDoDia: Demanda[],
  tecnicos: Tecnico[],
  p: ParametrosNop,
  hoje: Date = new Date(),
): AvaliacaoDoDia {
  const porTec = new Map<string, Demanda[]>()
  for (const d of demandasDoDia) {
    if (!d.tecnico_id) continue
    const l = porTec.get(d.tecnico_id)
    if (l) l.push(d)
    else porTec.set(d.tecnico_id, [d])
  }
  const ordenar = (a: Demanda, b: Demanda) =>
    (a.ordem_parada ?? Number.MAX_SAFE_INTEGER) - (b.ordem_parada ?? Number.MAX_SAFE_INTEGER) || a.numero - b.numero
  const roteiros: RoteiroAvaliado[] = [...porTec.entries()].map(([tid, its]) => {
    const itens = [...its].sort(ordenar)
    const tec = tecnicos.find(t => t.id === tid)
    const veiculo = itens.find(d => d.veiculo)?.veiculo ?? null
    const pt = paraOTecnico(p, tid)
    const sim = simular(paradasDe(itens), pt)
    return { tecnicoId: tid, tecnico: tec?.nome ?? 'Técnico', veiculo, itens, sim, avisos: [], saida: pt.inicio }
  })
  for (const r of roteiros) r.avisos = avisosDoRoteiro(r, p, hoje)
  roteiros.sort((a, b) => a.tecnico.localeCompare(b.tecnico, 'pt-BR'))

  const livres = tecnicos.filter(t => t.ativo && !porTec.has(t.id)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

  // ── avisos do dia
  const avisosDoDia: Aviso[] = []
  const quemTem = new Map<string, Set<string>>()
  for (const r of roteiros) for (const ps of r.sim.paradas) {
    const s = quemTem.get(ps.chave) ?? new Set<string>()
    s.add(r.tecnico)
    quemTem.set(ps.chave, s)
  }
  for (const [chave, quem] of quemTem) {
    if (quem.size < 2) continue
    const exemplo = roteiros.flatMap(r => r.sim.paradas).find(x => x.chave === chave)!
    avisosDoDia.push({ gravidade: 'atencao', texto: `${exemplo.cliente} (${exemplo.local}) está em ${quem.size} roteiros: ${[...quem].join(' e ')}. Um só não resolve?` })
  }
  const porVeiculo = new Map<string, string[]>()
  for (const r of roteiros) if (r.veiculo) porVeiculo.set(r.veiculo, [...(porVeiculo.get(r.veiculo) ?? []), r.tecnico])
  for (const [v, quem] of porVeiculo) {
    if (quem.length > 1) avisosDoDia.push({ gravidade: 'alerta', texto: `O veículo ${v} está com ${quem.join(' e ')} no mesmo dia.` })
  }

  // ── sugestões
  const sugestoes: Sugestao[] = []
  for (const r of roteiros) {
    const pt = paraOTecnico(p, r.tecnicoId)
    const atuais = r.sim.paradas.map(x => x.itens)
    const nova = melhorOrdem(atuais, pt)
    const mudou = nova.some((ps, i) => ps !== atuais[i])
    if (!mudou) continue
    const simNova = simular(nova, pt)
    const ganho = r.sim.chegadaNaBase - simNova.chegadaNaBase
    if (ganho >= 15) {
      sugestoes.push({
        tipo: 'reordenar',
        tecnicoId: r.tecnicoId,
        ganhoMin: ganho,
        novaOrdem: nova,
        texto: `${r.tecnico}: reordenar as paradas economiza ${duracao(ganho)} de estrada (volta às ${paraHora(simNova.chegadaNaBase)} em vez de ${paraHora(r.sim.chegadaNaBase)}). Nova ordem: ${nova.map(ps => ps[0].cliente_nome ?? '—').join(' → ')}.`,
      })
    }
  }

  // Quem estoura: passar uma parada inteira para quem tem folga, ou dividir.
  const receptores = [
    ...roteiros.filter(r => r.sim.folgaMin > p.folgaApertadoMin),
    ...livres.map(t => ({ tecnicoId: t.id, tecnico: t.nome, veiculo: t.veiculo_padrao, itens: [] as Demanda[], sim: simular([], paraOTecnico(p, t.id)), avisos: [], saida: paraOTecnico(p, t.id).inicio })),
  ]
  for (const r of roteiros.filter(x => x.sim.situacao === 'estoura')) {
    const paradas = r.sim.paradas.map(x => x.itens)
    let achou = false
    // Das últimas para as primeiras: é a do fim que está passando do horário.
    for (let i = paradas.length - 1; i >= 0 && !achou; i--) {
      const ps = paradas[i]
      const semEla = simular(paradas.filter((_, j) => j !== i), paraOTecnico(p, r.tecnicoId))
      let melhor: { rec: (typeof receptores)[number]; ordem: Demanda[][]; sim: Simulacao } | null = null
      for (const rec of receptores) {
        if (rec.tecnicoId === r.tecnicoId) continue
        const deles = rec.sim.paradas.map(x => x.itens)
        const pRec = paraOTecnico(p, rec.tecnicoId)
        const ordem = melhorOrdem([...deles, ps], pRec)
        const sim = simular(ordem, pRec)
        if (sim.folgaMin < 0) continue
        if (!melhor || sim.folgaMin > melhor.sim.folgaMin) melhor = { rec, ordem, sim }
      }
      if (!melhor) continue
      achou = true
      const travada = ps.find(d => !['AGUARDANDO_ROTEIRIZACAO', 'PLANEJADO', 'ROTEIRIZADO'].includes(d.status) || d.status_separacao !== 'NAO_SEPARADO')
      sugestoes.push({
        tipo: 'mover',
        deTecnicoId: r.tecnicoId,
        paraTecnicoId: melhor.rec.tecnicoId,
        paraVeiculo: melhor.rec.veiculo,
        itens: ps,
        novaOrdemDoOutro: melhor.ordem,
        aplicavel: !travada,
        motivoSemAplicar: travada ? 'tem item já separado ou em rota — passe na mão, avisando a expedição' : undefined,
        texto: `Passar ${nomeDaParada(ps)}, ${itensTxt(ps.length)}, de ${r.tecnico} para ${melhor.rec.tecnico}: ${r.tecnico} volta às ${paraHora(semEla.chegadaNaBase)} (${semEla.folgaMin >= 0 ? 'cabe' : `ainda ${duracao(-semEla.folgaMin)} além`}), ${melhor.rec.tecnico} às ${paraHora(melhor.sim.chegadaNaBase)}.`,
      })
    }
    if (!achou) {
      // Nenhuma parada inteira cabe em ninguém: diz quanto da maior cabe no dia.
      const maior = r.sim.paradas.reduce((a, b) => (b.atendimentoMin > a.atendimentoMin ? b : a))
      const excesso = -r.sim.folgaMin
      const porItem = maior.itens.length ? (maior.atendimentoMin - p.porParadaMin) / maior.itens.length : 15
      const tirar = Math.min(maior.itens.length, Math.ceil(excesso / Math.max(1, porItem)))
      sugestoes.push({
        tipo: 'dividir',
        tecnicoId: r.tecnicoId,
        texto: `${r.tecnico} não fecha o dia: nenhuma parada inteira cabe em outro técnico. Em ${maior.cliente} (${itensTxt(maior.itens.length)}), tirar ${tirar} — para outro dia ou para um segundo técnico — faz o roteiro caber.`,
      })
    }
  }

  return { data, roteiros, livres, avisosDoDia, sugestoes }
}
