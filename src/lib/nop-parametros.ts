// Os parâmetros do NOP no banco (0034): cada ajuste é uma linha, a última vale.
// Sem a migração aplicada (ou sem nada gravado), vale o padrão combinado — o
// NOP funciona do mesmo jeito, só não guarda ajuste.
import { db } from './index'
import type { SupabaseDb } from './supabaseDb'
import { parametrosCompletos, type ParametrosNop } from './nop'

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
