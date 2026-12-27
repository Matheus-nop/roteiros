// O feito no local (0035): o que o técnico fez a mais na parada, fora do
// roteiro — escolhido da lista, escrito (`feito-escrito.ts`), ou colado do
// Sisloc pelo escritório. Aqui, as chamadas ao banco; na demonstração, o
// mesmo que a função do banco faz, pela camada de dados.
import { db } from './index'
import type { SupabaseDb } from './supabaseDb'
import type { Demanda, Tipo } from './types'

const supa = () => (db.modo === 'supabase' ? (db as unknown as SupabaseDb).client : null)

export type Via = 'lista' | 'texto' | 'sisloc'
export interface NovoFeito { om: string | null; patrimonio: string | null; equipamento: string | null; tipo: Tipo; quantidade: number }
export interface ResultadoDoLancamento { concluidas: number; criadas: number; ignoradas: number }

export type SituacaoDoFeito = 'a_conferir' | 'aceito' | 'recusado'
export interface FeitoNoLocal {
  id: number
  demanda_id: string
  tecnico_id: string
  data: string
  via: Via
  ja_existia: boolean
  texto_original: string | null
  lancado_por_nome: string | null
  lancado_em: string
  om: string | null
  cliente_nome: string | null
  local: string | null
  tipo: Tipo
  equipamento_nome: string | null
  patrimonio: string | null
  quantidade: number
  situacao: SituacaoDoFeito
  conferencia_motivo: string | null
  conferido_por_nome: string | null
  conferido_em: string | null
}

function erroDoBanco(e: { code?: string; message?: string }): never {
  const m = e.message ?? 'Erro desconhecido'
  if (e.code === 'PGRST202' || e.code === 'PGRST205' || e.code === '42P01' || e.code === '42883') {
    throw new Error('Para lançar o feito no local, falta rodar a migração 0035 no Supabase.')
  }
  throw new Error(m)
}

export async function lancarFeitoNoLocal(p: {
  tecnicoId: string; data: string; cliente: string; local: string | null; via: Via; texto: string | null
  existentes: Demanda[]; novos: NovoFeito[]
  /** Só a demonstração usa: o veículo e a ordem da parada. */
  veiculo?: string | null; ordem?: number | null; usuarioNome?: string | null
}): Promise<ResultadoDoLancamento> {
  const c = supa()
  if (c) {
    const { data, error } = await c.rpc('lancar_feito_no_local', {
      p_tecnico: p.tecnicoId, p_data: p.data, p_cliente: p.cliente, p_local: p.local ?? '', p_via: p.via, p_texto: p.texto,
      p_existentes: p.existentes.map(d => d.id), p_novos: p.novos,
    })
    if (error) erroDoBanco(error)
    return data as ResultadoDoLancamento
  }
  // Demonstração: o mesmo que a função do banco faz, pela camada de dados.
  const agora = new Date().toISOString()
  const comum = { tecnico_id: p.tecnicoId, veiculo: p.veiculo ?? null, data_planejada: p.data, ordem_parada: p.ordem ?? null, status: 'FINALIZADO', finalizado_em: agora }
  const registro = (d: Partial<Demanda> & { id: string }, jaExistia: boolean) => ({
    id: Math.floor(Math.random() * 1e9), demanda_id: d.id, tecnico_id: p.tecnicoId, data: p.data, via: p.via, ja_existia: jaExistia,
    texto_original: p.texto, lancado_por_nome: p.usuarioNome ?? null, lancado_em: agora,
    om: d.om ?? null, cliente_nome: p.cliente, local: p.local, tipo: d.tipo, equipamento_nome: d.equipamento_nome ?? null,
    patrimonio: d.patrimonio ?? null, quantidade: d.quantidade ?? 1, situacao: 'a_conferir', conferencia_motivo: null, conferido_por_nome: null, conferido_em: null,
  })
  let concluidas = 0
  for (const d of p.existentes) {
    await db.update('demandas', d.id, comum)
    await db.insert('v_feitos_no_local', [registro(d, true)])
    concluidas++
  }
  const criadas = await db.insert<Demanda>('demandas', p.novos.map(n => ({
    ...comum, om: n.om, cliente_id: p.existentes[0]?.cliente_id ?? null, cliente_nome: p.cliente, local: p.local, tipo: n.tipo,
    equipamento_id: null, equipamento_nome: n.equipamento, patrimonio: n.patrimonio, quantidade: n.quantidade, unidade: null,
    data_abertura: p.data, data_reagendada: null, status_separacao: 'NAO_SEPARADO', conferencia: 'NAO_CONFERIDO',
    origem: 'NO_LOCAL', herdado_de_pendencia: false, observacao: null,
  })))
  if (criadas.length) await db.insert('v_feitos_no_local', criadas.map(d => registro(d, false)))
  return { concluidas, criadas: criadas.length, ignoradas: 0 }
}

export async function listarFeitos(f: { datas: string[]; tecnicoId?: string | null }): Promise<FeitoNoLocal[]> {
  if (!f.datas.length) return []
  const c = supa()
  if (!c) {
    const todos = await db.select<FeitoNoLocal>('v_feitos_no_local')
    return todos.filter(x => f.datas.includes(x.data) && (!f.tecnicoId || x.tecnico_id === f.tecnicoId))
  }
  let q = c.from('v_feitos_no_local').select('*').in('data', f.datas).order('lancado_em', { ascending: false }).limit(1000)
  if (f.tecnicoId) q = q.eq('tecnico_id', f.tecnicoId)
  const { data, error } = await q
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') return []
    erroDoBanco(error)
  }
  return (data ?? []) as FeitoNoLocal[]
}

export async function conferirFeito(id: number, aceito: boolean, motivo: string | null, usuarioNome?: string | null) {
  const c = supa()
  if (!c) {
    // Na demonstração o id é o número que o lançamento gravou: compara-se como veio.
    await db.update('v_feitos_no_local', id as unknown as string, {
      situacao: aceito ? 'aceito' : 'recusado', conferencia_motivo: motivo, conferido_por_nome: usuarioNome ?? null, conferido_em: new Date().toISOString(),
    })
    return
  }
  const { error } = await c.from('feitos_no_local_conferencias').insert({ feito_id: id, aceito, motivo: motivo?.trim() || null })
  if (error) {
    if (error.code === '23514') throw new Error('Para recusar, diga o motivo: é o que o técnico vai ler.')
    if (error.code === '42501') throw new Error('Só o ADMIN e o PCM conferem.')
    erroDoBanco(error)
  }
}
