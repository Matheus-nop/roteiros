// Documentos de campo (migração 0023): o comprovante que o Sisloc emitiria,
// feito no app quando o Sisloc está fora do ar — com a nossa assinatura e a do
// cliente, na tela ou por link.
//
// Os quatro modelos seguem os comprovantes do Sisloc (manutenção local e
// devolução vieram dos PDFs de exemplo; retirada para manutenção e entrega de
// locação seguem o mesmo desenho). O texto de cada um mora aqui, num lugar só.
import { db } from './index'
import type { SupabaseDb } from './supabaseDb'
import type { Demanda, Tipo } from './types'

export type TipoDocumento = 'DEVOLUCAO' | 'MANUTENCAO_LOCAL' | 'RETIRADA_MANUTENCAO' | 'ENTREGA_LOCACAO'

export interface LinhaEquipamento {
  qtde: string
  un: string
  codigo: string
  descricao: string
  patrimonio: string
}

/** O miolo do papel. Tudo texto: é o que foi escrito, não o que o cadastro diz hoje. */
export interface DadosDocumento {
  /** Nº da OM, da ficha ou do contrato — o rótulo depende do tipo. */
  referencia: string
  /** O contrato de locação (manutenção e entrega). */
  contrato: string
  data_prevista: string
  cliente: string
  endereco: string
  cnpj: string
  fone: string
  /** Local de retirada (devolução, retirada) ou de entrega (locação). */
  local: string
  obra: string
  contato: string
  fone_contato: string
  equipamentos: LinhaEquipamento[]
  relato: string
  problema: string
  observacoes: string
  cidade: string
}

export interface ModeloDocumento {
  rotulo: string
  titulo: string
  /** O rótulo do número de referência, na caixa do canto. */
  rotuloReferencia: string
  declaracao: string
  rotuloLocal: string
  /** Manutenção: relato do cliente, problema, observações técnicas e o tipo de manutenção. */
  manutencao: string | null
  nossoRotulo: string
  clienteRotulo: string
}

export const MODELOS: Record<TipoDocumento, ModeloDocumento> = {
  DEVOLUCAO: {
    rotulo: 'Devolução',
    titulo: 'COMPROVANTE DE DEVOLUÇÃO DE EQUIPAMENTOS',
    rotuloReferencia: 'FICHA',
    declaracao: 'DECLARO(AMOS) para todos os fins e efeitos de direito que recebi(emos) a devolução do(s) equipamento(s) abaixo discriminado(s):',
    rotuloLocal: 'Local Retirada',
    manutencao: null,
    nossoRotulo: 'Assinatura do Técnico',
    clienteRotulo: 'Assinatura do Cliente',
  },
  MANUTENCAO_LOCAL: {
    rotulo: 'Manutenção no local',
    titulo: 'COMPROVANTE DE MANUTENÇÃO LOCAL',
    rotuloReferencia: 'Nº DA OM',
    declaracao: 'DECLARO(AMOS) para todos os fins e efeitos de direito que estamos executando a manutenção abaixo:',
    rotuloLocal: 'Local Retirada',
    manutencao: 'Manutenção realizada no local',
    nossoRotulo: 'Assinatura do Técnico',
    clienteRotulo: 'Assinatura do Responsável Obra',
  },
  RETIRADA_MANUTENCAO: {
    rotulo: 'Retirada para manutenção',
    titulo: 'COMPROVANTE DE RETIRADA PARA MANUTENÇÃO',
    rotuloReferencia: 'Nº DA OM',
    declaracao: 'DECLARO(AMOS) para todos os fins e efeitos de direito que o(s) equipamento(s) abaixo foi(ram) retirado(s) para manutenção na empresa NOVA OPÇÃO:',
    rotuloLocal: 'Local Retirada',
    manutencao: 'Retirada para manutenção na empresa',
    nossoRotulo: 'Assinatura do Técnico',
    clienteRotulo: 'Assinatura do Responsável Obra',
  },
  ENTREGA_LOCACAO: {
    rotulo: 'Entrega de locação',
    titulo: 'COMPROVANTE DE ENTREGA DE EQUIPAMENTOS',
    rotuloReferencia: 'CONTRATO',
    declaracao: 'DECLARO(AMOS) para todos os fins e efeitos de direito que recebi(emos), em caráter de locação, o(s) equipamento(s) abaixo discriminado(s):',
    rotuloLocal: 'Local Entrega',
    manutencao: null,
    nossoRotulo: 'Assinatura Nova Opção',
    clienteRotulo: 'Assinatura do Cliente',
  },
}

export const TIPOS_DOCUMENTO = Object.keys(MODELOS) as TipoDocumento[]

/** O documento que o card pede, pelo tipo da demanda. */
export function tipoDoCard(tipo: Tipo | string | null | undefined): TipoDocumento {
  const t = String(tipo ?? '').toUpperCase()
  if (t.startsWith('MANUTEN')) return 'MANUTENCAO_LOCAL'
  if (t.includes('ORÇAMENTO') || t.includes('ORCAMENTO') || t === 'RETORNO') return 'RETIRADA_MANUTENCAO'
  if (t === 'DEVOLUÇÃO' || t === 'DEVOLUCAO' || t === 'RETIRADA') return 'DEVOLUCAO'
  return 'ENTREGA_LOCACAO'
}

export const EMPRESA = {
  razao: 'NOVA OPÇÃO 2008 MÁQUINAS E SERVIÇOS LTDA',
  endereco: 'EST DEPUTADO DARCILIO AYRES RAUNHETTI, 289 - GALPÃO LOTE 22 QUADRA 3 - VILA OPERARIA - NOVA IGUAÇU - RJ',
  contato: 'Tel.: (21) 3773-4358  Email: contato@novaopcaoequipamentos.com.br',
  site: 'www.novaopcaoequipamentos.com.br',
  social: '@grupo.novaopcao',
}

export const linhaVazia = (): LinhaEquipamento => ({ qtde: '1', un: 'un', codigo: '', descricao: '', patrimonio: '' })

export function dadosVazios(): DadosDocumento {
  return {
    referencia: '', contrato: '', data_prevista: '', cliente: '', endereco: '', cnpj: '', fone: '',
    local: '', obra: '', contato: '', fone_contato: '', equipamentos: [linhaVazia()],
    relato: '', problema: '', observacoes: '', cidade: 'NOVA IGUAÇU',
  }
}

/** O papel nasce do card: cliente, local, OM, data e os equipamentos da parada. */
export function dadosDosCards(cards: Demanda[]): DadosDocumento {
  const d = dadosVazios()
  const c0 = cards[0]
  if (!c0) return d
  d.cliente = c0.cliente_nome ?? ''
  d.local = c0.local ?? ''
  d.endereco = c0.local ?? ''
  d.referencia = [...new Set(cards.map(c => c.om).filter(Boolean))].join(' / ')
  d.data_prevista = c0.data_planejada ?? ''
  d.equipamentos = cards.map(c => ({
    qtde: String(c.quantidade ?? 1),
    un: c.unidade || 'un',
    codigo: '',
    descricao: c.equipamento_nome ?? '',
    patrimonio: c.patrimonio ?? '',
  }))
  if (!d.equipamentos.length) d.equipamentos = [linhaVazia()]
  return d
}

export const numeroDoc = (n: number | null | undefined) => (n ? `APP-${String(n).padStart(6, '0')}` : 'APP-——')

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export function dataPorExtenso(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  const p = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: 'numeric', year: 'numeric' })
    .formatToParts(d)
  const v = (t: string) => p.find(x => x.type === t)?.value ?? ''
  return `${v('day')} de ${MESES[Number(v('month')) - 1]} de ${v('year')}`
}
export function dataHora(iso: string | null | undefined): string {
  if (!iso) return ''
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }).replace(',', '')
}
export function dataCurta(iso: string | null | undefined): string {
  if (!iso) return ''
  const so = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso
  return new Date(so).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
}

// ---------------------------------------------------------------- o registro
export interface DocumentoCampo {
  id: string
  numero: number
  tipo: TipoDocumento
  demanda_id: string | null
  tecnico_id: string | null
  dados: DadosDocumento
  nosso_nome: string
  nosso_cargo: string | null
  nosso_documento: string | null
  nossa_assinatura: string | null
  nosso_assinou_em: string
  link_token: string
  criado_por: string
  criado_em: string
  cliente_nome: string | null
  cliente_cargo: string | null
  cliente_documento: string | null
  cliente_assinatura: string | null
  cliente_assinou_em: string | null
  cliente_via: 'tela' | 'link' | null
  lancado_no_sisloc: boolean
  lancado_em: string | null
  lancado_observacao: string | null
}

export interface AssinaturaPessoa {
  nome: string
  cargo: string
  documento: string
  assinatura: string
  em: string
}

const supa = () => (db.modo === 'supabase' ? (db as unknown as SupabaseDb).client : null)

/** A lista, SEM as imagens das assinaturas — trezentos documentos não podem pesar 20 MB. */
const COLUNAS_LISTA =
  'id, numero, tipo, demanda_id, tecnico_id, dados, nosso_nome, nosso_cargo, nosso_assinou_em, link_token, criado_por, criado_em, ' +
  'cliente_nome, cliente_cargo, cliente_assinou_em, cliente_via, lancado_no_sisloc, lancado_em, lancado_observacao'

function erroDoBanco(e: { message?: string; code?: string } | null): never {
  const m = e?.message ?? 'Erro desconhecido'
  if (e?.code === 'PGRST205' || e?.code === '42P01' || /v_documentos_campo|documentos_campo/.test(m)) {
    throw new Error('Os documentos ainda não estão no banco: falta rodar a migração 0023 no Supabase.')
  }
  throw new Error(m)
}

export async function listarDocumentos(): Promise<DocumentoCampo[]> {
  const c = supa()
  if (!c) return (await db.select<DocumentoCampo>('v_documentos_campo')).sort((a, b) => b.criado_em.localeCompare(a.criado_em))
  const { data, error } = await c.from('v_documentos_campo').select(COLUNAS_LISTA).order('criado_em', { ascending: false }).limit(500)
  if (error) erroDoBanco(error)
  return (data ?? []) as unknown as DocumentoCampo[]
}

export async function lerDocumento(id: string): Promise<DocumentoCampo | null> {
  const c = supa()
  if (!c) return (await db.select<DocumentoCampo>('v_documentos_campo', { eq: { id } }))[0] ?? null
  const { data, error } = await c.from('v_documentos_campo').select('*').eq('id', id).maybeSingle()
  if (error) erroDoBanco(error)
  return (data as DocumentoCampo) ?? null
}

export async function emitirDocumento(p: {
  tipo: TipoDocumento
  dados: DadosDocumento
  demandaId: string | null
  tecnicoId: string | null
  nosso: AssinaturaPessoa
  cliente: AssinaturaPessoa | null
  usuarioId: string
}): Promise<string> {
  const linha = {
    tipo: p.tipo,
    dados: p.dados,
    demanda_id: p.demandaId,
    tecnico_id: p.tecnicoId,
    nosso_nome: p.nosso.nome.trim(),
    nosso_cargo: p.nosso.cargo.trim() || null,
    nosso_documento: p.nosso.documento.trim() || null,
    nossa_assinatura: p.nosso.assinatura,
    nosso_assinou_em: p.nosso.em,
    criado_por: p.usuarioId,
  }
  const c = supa()
  let id: string
  if (c) {
    const { data, error } = await c.from('documentos_campo').insert(linha).select('id').single()
    if (error) erroDoBanco(error)
    id = (data as { id: string }).id
  } else {
    // Demonstração: a view é a própria tabela.
    const [r] = await db.insert<{ id: string }>('v_documentos_campo', [{
      ...linha, id: crypto.randomUUID(), numero: Math.floor(Math.random() * 900) + 100,
      link_token: crypto.randomUUID(), criado_em: new Date().toISOString(), lancado_no_sisloc: false,
    }])
    id = r.id
  }
  if (p.cliente) await assinarNaTela(id, p.cliente, p.usuarioId)
  return id
}

export async function assinarNaTela(documentoId: string, a: AssinaturaPessoa, usuarioId: string) {
  const c = supa()
  if (!c) {
    await db.update('v_documentos_campo', documentoId, {
      cliente_nome: a.nome, cliente_cargo: a.cargo, cliente_documento: a.documento,
      cliente_assinatura: a.assinatura, cliente_assinou_em: a.em, cliente_via: 'tela',
    })
    return
  }
  const { error } = await c.from('documentos_campo_assinaturas').insert({
    documento_id: documentoId,
    nome: a.nome.trim(),
    cargo: a.cargo.trim() || null,
    documento: a.documento.trim() || null,
    assinatura: a.assinatura,
    assinou_em: a.em,
    via: 'tela',
    registrado_por: usuarioId,
  })
  if (error) {
    if (error.code === '23505') throw new Error('O cliente já assinou este documento.')
    erroDoBanco(error)
  }
}

export async function marcarLancado(documentoId: string, lancado: boolean, usuarioId: string) {
  const c = supa()
  if (!c) { await db.update('v_documentos_campo', documentoId, { lancado_no_sisloc: lancado, lancado_em: lancado ? new Date().toISOString() : null }); return }
  const { error } = await c.from('documentos_campo_lancamentos').insert({ documento_id: documentoId, lancado, lancado_por: usuarioId })
  if (error) erroDoBanco(error)
}

// ---------------------------------------------------------------- o link (sem login)
export interface DocumentoPeloLink {
  numero: number
  tipo: TipoDocumento
  dados: DadosDocumento
  nosso_nome: string
  nosso_cargo: string | null
  nosso_documento: string | null
  nossa_assinatura: string
  nosso_assinou_em: string
  criado_em: string
  vence_em: string
  cliente_nome: string | null
  cliente_cargo: string | null
  cliente_documento: string | null
  cliente_assinatura: string | null
  cliente_assinou_em: string | null
}

export async function documentoPeloLink(token: string): Promise<DocumentoPeloLink | null> {
  const c = supa()
  if (!c) throw new Error('O link de assinatura só funciona com o banco real.')
  const { data, error } = await c.rpc('documento_pelo_link', { p_token: token })
  if (error) erroDoBanco(error)
  return (data as DocumentoPeloLink) ?? null
}

export async function assinarPeloLink(token: string, a: Omit<AssinaturaPessoa, 'em'>) {
  const c = supa()
  if (!c) throw new Error('O link de assinatura só funciona com o banco real.')
  const { error } = await c.rpc('assinar_documento_pelo_link', {
    p_token: token, p_nome: a.nome, p_cargo: a.cargo, p_documento: a.documento, p_assinatura: a.assinatura,
  })
  if (error) throw new Error((error.message ?? '').replace(/^.*?:\s*/, '') || 'Não foi possível assinar.')
}

export const linkDeAssinatura = (token: string) => `${window.location.origin}/assinar/${token}`

export function textoDoWhatsApp(doc: { numero: number; tipo: TipoDocumento; dados: DadosDocumento; link_token: string }) {
  return `Olá! Segue o ${MODELOS[doc.tipo].titulo.toLowerCase()} ${numeroDoc(doc.numero)} da Nova Opção` +
    `${doc.dados.cliente ? ` (${doc.dados.cliente})` : ''} para sua assinatura: ${linkDeAssinatura(doc.link_token)}`
}
