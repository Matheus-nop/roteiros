// Os parâmetros do NOP no banco (0034): cada ajuste é uma linha, a última vale.
// Sem a migração aplicada (ou sem nada gravado), vale o padrão combinado — o
// NOP funciona do mesmo jeito, só não guarda ajuste.
import { db } from './index'
import type { SupabaseDb } from './supabaseDb'
import { parametrosCompletos, type ParametrosNop } from './nop'
import type { Demanda } from './types'
import { iniciosDosRoteiros, type Inicios, type PassagemParaARua } from './nop-inicio'

const TABELA = 'nop_parametros'
const supa = () => (db.modo === 'supabase' ? (db as unknown as SupabaseDb).client : null)

export interface ParametrosGravados {
  parametros: ParametrosNop
  /** Quando e por quem foi o último ajuste; nulo quando vale o padrão. */
  em: string | null
  por: string | null
  /** A 0034 não está no banco: ajustar avisa. */
  semTabela: boolean
}

export async function lerParametrosNop(): Promise<ParametrosGravados> {
  const c = supa()
  if (!c) {
    const linhas = await db.select<{ parametros: Partial<ParametrosNop>; criado_em: string }>(TABELA)
    const ultima = [...linhas].sort((a, b) => b.criado_em.localeCompare(a.criado_em))[0]
    return { parametros: parametrosCompletos(ultima?.parametros), em: ultima?.criado_em ?? null, por: null, semTabela: false }
  }
  const { data, error } = await c.from(TABELA).select('parametros, criado_em, criado_por').order('id', { ascending: false }).limit(1).maybeSingle()
  if (error) return { parametros: parametrosCompletos(null), em: null, por: null, semTabela: true }
  if (!data) return { parametros: parametrosCompletos(null), em: null, por: null, semTabela: false }
  const { data: perfil } = await c.from('perfis').select('nome').eq('id', data.criado_por).maybeSingle()
  return {
    parametros: parametrosCompletos(data.parametros as Partial<ParametrosNop>),
    em: data.criado_em as string,
    por: (perfil?.nome as string | undefined) ?? null,
    semTabela: false,
  }
}

export async function gravarParametrosNop(p: ParametrosNop): Promise<void> {
  const c = supa()
  if (!c) {
    await db.insert(TABELA, [{ id: crypto.randomUUID(), parametros: p, criado_em: new Date().toISOString() }])
    return
  }
  const { error } = await c.from(TABELA).insert({ parametros: p })
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') throw new Error('Para guardar o ajuste do NOP, falta rodar a migração 0034 no Supabase.')
    if (error.code === '42501') throw new Error('Só o ADMIN e o PCM ajustam os tempos do NOP.')
    throw new Error(error.message)
  }
}

/**
 * As demandas concluídas num período (pela data do roteiro), para o NOP
 * aprender (fase 3). O Supabase devolve no máximo mil linhas por pedido: lê em
 * páginas, até 20 mil.
 */
export async function lerConcluidas(desde: string, ate: string): Promise<Demanda[]> {
  const c = supa()
  if (!c) {
    const todas = await db.select<Demanda>('demandas', { in: { status: ['FINALIZADO'] } })
    return todas.filter(d => d.data_planejada && d.data_planejada >= desde && d.data_planejada <= ate && d.finalizado_em && d.tecnico_id)
  }
  const out: Demanda[] = []
  const pagina = 1000
  for (let de = 0; de < 20_000; de += pagina) {
    const { data, error } = await c.from('demandas').select('*')
      .eq('status', 'FINALIZADO').not('tecnico_id', 'is', null).not('finalizado_em', 'is', null)
      .gte('data_planejada', desde).lte('data_planejada', ate)
      .order('id').range(de, de + pagina - 1)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as Demanda[]))
    if (!data || data.length < pagina) break
  }
  return out
}

/** As saídas para a rua (Iniciar rota) de um período, pelo histórico. */
export async function lerInicios(desde: string, ate: string): Promise<Inicios> {
  const c = supa()
  if (!c) {
    const hs = await db.select<{ alterado_em: string; status_anterior: string | null; status_novo: string | null; snapshot: Partial<Demanda> }>('historico')
    return iniciosDosRoteiros(hs
      .filter(h => h.status_novo === 'EM_DESLOCAMENTO' && h.status_anterior !== 'EM_DESLOCAMENTO')
      .map(h => ({ alterado_em: h.alterado_em, tecnico_id: h.snapshot?.tecnico_id ?? null, data_planejada: h.snapshot?.data_planejada ?? null }))
      .filter(l => l.data_planejada && l.data_planejada >= desde && l.data_planejada <= ate))
  }
  const linhas: PassagemParaARua[] = []
  const pagina = 1000
  for (let de = 0; de < 20_000; de += pagina) {
    const { data, error } = await c.from('historico')
      .select('alterado_em, tecnico_id:snapshot->>tecnico_id, data_planejada:snapshot->>data_planejada')
      .eq('status_novo', 'EM_DESLOCAMENTO').neq('status_anterior', 'EM_DESLOCAMENTO')
      .gte('alterado_em', `${desde}T00:00:00-03:00`).lte('alterado_em', `${ate}T23:59:59-03:00`)
      .order('alterado_em').range(de, de + pagina - 1)
    if (error) throw new Error(error.message)
    linhas.push(...((data ?? []) as unknown as PassagemParaARua[]))
    if (!data || data.length < pagina) break
  }
  return iniciosDosRoteiros(linhas)
}
