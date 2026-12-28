// Os itens gastos na manutenção: o técnico marca na demanda, o almoxarifado
// transfere no Sisloc e confirma no app de Estoque, e só então o saldo baixa.
//
// As tabelas e as funções moram no schema `estoque`, do mesmo banco (migração
// 0136 do Estoque). O técnico não é usuário de lá: tudo passa pelas funções,
// que conferem se a demanda é dele.
import { db } from './index'
import type { SupabaseDb } from './supabaseDb'
import type { ItemDaLista, NoCarrinho } from './gastos-lista'

const supa = () => (db.modo === 'supabase' ? (db as unknown as SupabaseDb).client : null)

export type SituacaoDoGasto = 'pendente' | 'confirmado' | 'recusado'
export interface GastoLancado {
  id: string
  demanda_id: string
  descricao: string
  codigo: string | null
  quantidade: number
  unidade: string
  lancado_em: string
  situacao: SituacaoDoGasto
  motivo: string | null
}

/** A migração do Estoque ainda não rodou: a tela esconde o botão em vez de quebrar. */
const semMigracao = (codigo?: string) => ['PGRST202', 'PGRST106', '42883', '3F000'].includes(codigo ?? '')

export async function listarItensParaGasto(): Promise<ItemDaLista[]> {
  const c = supa()
  if (!c) return LISTA_DEMO
  // O PostgREST devolve no máximo 1000 por vez; a lista passa disso quando crescer.
  const todos: ItemDaLista[] = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await c.schema('estoque').rpc('itens_para_gasto').range(de, de + 999)
    if (error) throw new Error(error.message)
    todos.push(...((data ?? []) as ItemDaLista[]))
    if ((data ?? []).length < 1000) return todos
  }
}

/** Os gastos destas demandas, ou `null` quando o banco ainda não tem a função. */
export async function listarGastos(demandaIds: string[]): Promise<GastoLancado[] | null> {
  const c = supa()
  if (!c) return db.select<GastoLancado>('demo_gastos', { in: { demanda_id: demandaIds } })
  if (!demandaIds.length) return []
  const { data, error } = await c.schema('estoque').rpc('gastos_das_demandas', { p_demandas: demandaIds })
  if (error) {
    if (semMigracao(error.code)) return null
    throw new Error(error.message)
  }
  return (data ?? []) as GastoLancado[]
}

export async function lancarGastos(demandaId: string, itens: NoCarrinho[]): Promise<void> {
  const c = supa()
  if (!c) {
    await db.insert('demo_gastos', itens.map(i => ({
      id: i.id, demanda_id: demandaId, descricao: i.item.nome, codigo: i.item.codigo, quantidade: i.quantidade,
      unidade: i.item.unidade, lancado_em: new Date().toISOString(), situacao: 'pendente', motivo: null,
    })))
    return
  }
  const { error } = await c.schema('estoque').rpc('lancar_gastos', {
    p_demanda: demandaId,
    p_itens: itens.map(i => ({
      id: i.id, quantidade: i.quantidade,
      ...(i.item.origem === 'material' ? { material_id: i.item.id }
        : i.item.origem === 'checklist' ? { peca_id: i.item.id }
          : { descricao: i.item.nome }),
    })),
  })
  if (error) throw new Error(error.message)
}

export async function retirarGasto(id: string): Promise<void> {
  const c = supa()
  if (!c) return db.remove('demo_gastos', id)
  const { error } = await c.schema('estoque').rpc('retirar_gasto', { p_gasto: id })
  if (error) throw new Error(error.message)
}

const LISTA_DEMO: ItemDaLista[] = [
  { origem: 'checklist', id: '1', nome: 'CORREIA A34 (PLACA CSM PV 95) · CONTINENTAL', codigo: null, unidade: 'un' },
  { origem: 'checklist', id: '2', nome: 'FILTRO DE AR MOTOR 5,5HP', codigo: '1400031', unidade: 'un' },
  { origem: 'checklist', id: '3', nome: 'JOGO DE JUNTA P/ MOTOR 13HP', codigo: '90301666', unidade: 'un' },
  { origem: 'checklist', id: '4', nome: 'VELA DE IGNIÇÃO P/ MOTORES 5,5 E 13HP', codigo: 'BPR6ES', unidade: 'un' },
  { origem: 'material', id: 'm1', nome: 'MANGUEIRA FLEXÍVEL', codigo: null, unidade: 'm' },
  { origem: 'material', id: 'm2', nome: 'PONTEIRO', codigo: null, unidade: 'un' },
]
