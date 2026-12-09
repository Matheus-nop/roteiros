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

export type TipoDocumento = 'DEVOLUCAO' | 'MANUTENCAO_LOCAL' | 'RETIRADA_MANUTENCAO' | 'ENTREGA_LOCACAO' | 'TROCA'
  | 'ENTRADA_MANUTENCAO' | 'ENTREGA_POS_MANUTENCAO' | 'CONTRATO'

export interface LinhaEquipamento {
  qtde: string
  un: string
  codigo: string
  descricao: string
  patrimonio: string
  /** Entrega de locação: o valor de UMA unidade no período, como foi digitado ("350,00"). */
  valor?: string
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
  /** Na troca, o que VAI para o cliente; nos outros, os equipamentos do papel. */
  equipamentos: LinhaEquipamento[]
  /** Só na troca (0027): o que VEM do cliente — o devolvido. */
  retirados?: LinhaEquipamento[]
  /** Na troca: quem vendeu (o Sisloc imprime). */
  vendedor?: string
  relato: string
  problema: string
  observacoes: string
  cidade: string
  /** Entrega de locação: o período do valor (DIA, SEMANA, QUINZENA, MES). */
  periodo?: PeriodoLocacao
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
  /** O rótulo do "Problema" no bloco de manutenção (na entrega após manutenção, é o serviço executado). */
  rotuloProblema?: string
  /** Troca (0027): dois quadros de equipamentos, o que vem e o que vai, e a declaração DEPOIS deles. */
  troca?: boolean
  /** Entrega de locação: cada equipamento tem o valor, e o papel soma. */
  valores?: boolean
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
    valores: true,
  },
  // O "Comprovante de Substituição de Equipamentos" do Sisloc, texto do exemplo.
  TROCA: {
    rotulo: 'Troca',
    titulo: 'COMPROVANTE DE SUBSTITUIÇÃO DE EQUIPAMENTOS',
    rotuloReferencia: 'CONTRATO',
    declaracao: 'Declaro ter recebido o equipamento acima, tê-lo testado e aprovado e que o mesmo se encontra em perfeito estado de limpeza, segurança e funcionamento. Declaro ainda, entender de sua correta utilização, pelo que me obrigo a devolvê-lo em idênticas condições de limpeza, segurança e funcionamento ao final desta locação.',
    rotuloLocal: 'Local Retirada',
    manutencao: null,
    nossoRotulo: 'Assinatura do Técnico',
    clienteRotulo: 'Assinatura do Cliente',
    troca: true,
  },
  // 0029: o equipamento que CHEGA à Nova Opção para o conserto…
  ENTRADA_MANUTENCAO: {
    rotulo: 'Entrada para manutenção',
    titulo: 'COMPROVANTE DE ENTRADA PARA MANUTENÇÃO',
    rotuloReferencia: 'Nº DA OM',
    declaracao: 'DECLARO(AMOS) para todos os fins e efeitos de direito que o(s) equipamento(s) abaixo deu(deram) entrada para manutenção nas dependências da NOVA OPÇÃO:',
    rotuloLocal: 'Local de Origem',
    manutencao: 'Entrada para manutenção na empresa',
    rotuloProblema: 'Defeito constatado na entrada',
    nossoRotulo: 'Assinatura do Recebedor',
    clienteRotulo: 'Assinatura do Cliente',
  },
  // …e o que VOLTA consertado ao cliente.
  ENTREGA_POS_MANUTENCAO: {
    rotulo: 'Entrega após manutenção',
    titulo: 'COMPROVANTE DE ENTREGA APÓS MANUTENÇÃO',
    rotuloReferencia: 'Nº DA OM',
    declaracao: 'DECLARO(AMOS) para todos os fins e efeitos de direito que recebi(emos), após a manutenção, o(s) equipamento(s) abaixo discriminado(s):',
    rotuloLocal: 'Local Entrega',
    manutencao: 'Entrega após manutenção',
    rotuloProblema: 'Serviço executado',
    nossoRotulo: 'Assinatura do Técnico',
    clienteRotulo: 'Assinatura do Cliente',
  },
  // 0032: o contrato de locação que o CRM gera, em PDF. O papel é o PDF — este
  // modelo só dá nome e rótulo; as assinaturas vão nos lugares do próprio PDF.
  CONTRATO: {
    rotulo: 'Contrato de locação (PDF)',
    titulo: 'CONTRATO DE LOCAÇÃO DE EQUIPAMENTOS',
    rotuloReferencia: 'CONTRATO',
    declaracao: '',
    rotuloLocal: 'Local da obra',
    manutencao: null,
    nossoRotulo: 'Assinatura da locadora',
    clienteRotulo: 'Assinatura da locatária',
  },
}

export const TIPOS_DOCUMENTO = Object.keys(MODELOS) as TipoDocumento[]
/** Os que se imprimem em branco: o contrato não, que é o PDF do CRM. */
export const TIPOS_EM_BRANCO: TipoDocumento[] = TIPOS_DOCUMENTO.filter(t => t !== 'CONTRATO')

/** O documento que o card pede, pelo tipo da demanda. */
export function tipoDoCard(tipo: Tipo | string | null | undefined): TipoDocumento {
  const t = String(tipo ?? '').toUpperCase()
  if (t === 'TROCA') return 'TROCA'
  if (t === 'RETORNO AO CLIENTE') return 'ENTREGA_POS_MANUTENCAO'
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
    local: '', obra: '', contato: '', fone_contato: '', equipamentos: [linhaVazia()], retirados: [linhaVazia()], vendedor: '',
    relato: '', problema: '', observacoes: '', cidade: 'NOVA IGUAÇU',
  }
}

/** O papel nasce do card: cliente, local, OM, data e os equipamentos da parada. */
export function dadosDosCards(cards: Demanda[]): DadosDocumento {
  const d = dadosVazios()
  const c0 = cards[0]
  if (!c0) return d
  d.cliente = c0.cliente_nome ?? ''
  // O `local` do card é a região ("PENHA - ZONA NORTE"), não o endereço: o
  // endereço vem do CRM (`clientesDoCrm`), ou se digita.
  d.local = c0.local ?? ''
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

/** `APP-000123`, e `APP-000123 rev. 1` na revisão (0026): alterar não troca o número. */
export const numeroDoc = (n: number | null | undefined, revisao?: number | null) =>
  (n ? `APP-${String(n).padStart(6, '0')}` : 'APP-——') + (revisao ? ` rev. ${revisao}` : '')

/** O número que o papel mostra: o da linhagem, com a revisão. */
export const numeroDoDocumento = (d: { numero: number; numero_base?: number | null; revisao?: number | null }) =>
  numeroDoc(d.numero_base ?? d.numero, d.revisao)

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
  // ── 0026: a revisão. Antes dela, ausentes.
  substitui_id?: string | null
  origem_id?: string | null
  numero_base?: number | null
  revisao?: number | null
  substituido_por_id?: string | null
  assinaturas_retiradas?: number | null
  // ── 0028: a correção administrativa (sem colher assinatura de novo).
  correcao_motivo?: string | null
  correcao_por?: string | null
  correcao_em?: string | null
  /** 0030: o tipo de antes, quando a correção trocou o tipo. */
  correcao_tipo_anterior?: TipoDocumento | null
  /** 0032: o PDF do contrato (só no tipo CONTRATO). */
  pdf_id?: string | null
  /** 0033: excluído (aberto por engano) — quando, por quê e por quem. */
  excluido_em?: string | null
  excluido_motivo?: string | null
  excluido_por?: string | null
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
const COLUNAS_0026 = ', substitui_id, origem_id, numero_base, revisao, substituido_por_id, assinaturas_retiradas'
const COLUNAS_0028 = ', correcao_motivo, correcao_por, correcao_em'
const COLUNAS_0030 = ', correcao_tipo_anterior'
const COLUNAS_0032 = ', pdf_id'
const COLUNAS_0033 = ', excluido_em, excluido_motivo, excluido_por'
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
  // Da mais nova para a mais velha: sem a 0028 (ou a 0026), a view não tem
  // as colunas dela, e a lista lê como antes em vez de quebrar.
  let data: unknown[] | null = null
  let error: { code?: string; message?: string } | null = null
  for (const colunas of [COLUNAS_LISTA + COLUNAS_0026 + COLUNAS_0028 + COLUNAS_0030 + COLUNAS_0032 + COLUNAS_0033,
    COLUNAS_LISTA + COLUNAS_0026 + COLUNAS_0028 + COLUNAS_0030 + COLUNAS_0032,
    COLUNAS_LISTA + COLUNAS_0026 + COLUNAS_0028 + COLUNAS_0030, COLUNAS_LISTA + COLUNAS_0026 + COLUNAS_0028,
    COLUNAS_LISTA + COLUNAS_0026, COLUNAS_LISTA]) {
    ;({ data, error } = await c.from('v_documentos_campo').select(colunas).order('criado_em', { ascending: false }).limit(500))
    if (error?.code !== '42703') break
  }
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
  /** Alterar (0026): o documento que esta revisão substitui. */
  substituiId?: string | null
  /** 0032: o PDF do contrato. */
  pdfId?: string | null
}): Promise<string> {
  const linha: Record<string, unknown> = {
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
  if (p.substituiId) linha.substitui_id = p.substituiId
  if (p.pdfId) linha.pdf_id = p.pdfId
  const c = supa()
  let id: string
  if (c) {
    const { data, error } = await c.from('documentos_campo').insert(linha).select('id').single()
    if (error) {
      if (error.code === '23505') throw new Error('Este documento já foi alterado: abra a revisão que vale e altere a partir dela.')
      if (p.pdfId && (error.code === '42703' || error.code === '23514' || /pdf_id|tipo_check/.test(error.message))) throw new Error('Para o contrato em PDF, falta rodar a migração 0032 no Supabase.')
      if (error.code === '42703' || /substitui_id/.test(error.message)) throw new Error('Para alterar documento, falta rodar a migração 0026 no Supabase.')
      erroDoBanco(error)
    }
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
    if (error.code === '23505' || error.code === '42501') throw new Error('O cliente já assinou este documento (ou ele foi alterado). Atualize a tela.')
    erroDoBanco(error)
  }
}

/** Retira a assinatura do cliente que vale (0026): fica guardada, com o motivo, e deixa de valer. */
export async function retirarAssinatura(documentoId: string, motivo: string) {
  const c = supa()
  if (!c) {
    await db.update('v_documentos_campo', documentoId, {
      cliente_nome: null, cliente_cargo: null, cliente_documento: null, cliente_assinatura: null, cliente_assinou_em: null, cliente_via: null,
    })
    return
  }
  const { data, error } = await c.from('v_documentos_campo_assinatura_valida').select('id').eq('documento_id', documentoId).maybeSingle()
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') throw new Error('Para retirar a assinatura, falta rodar a migração 0026 no Supabase.')
    erroDoBanco(error)
  }
  if (!data) throw new Error('Este documento não tem assinatura do cliente valendo.')
  const r = await c.from('documentos_campo_assinatura_retiradas').insert({ assinatura_id: (data as { id: number }).id, motivo: motivo.trim() })
  if (r.error) erroDoBanco(r.error)
}

// ---------------------------------------------------------------- o rascunho (0026)
export interface Rascunho {
  id: string
  tipo: TipoDocumento
  demanda_id: string | null
  /** 0031: é um CHAMADO — o pedido do escritório que já foi para a Fila. */
  chamado?: boolean
  /** 0031: as demandas que o chamado abriu na Fila (uma por equipamento). */
  demanda_ids?: string[]
  /** 0032: o PDF do contrato. */
  pdf_id?: string | null
  tecnico_id: string | null
  substitui_id: string | null
  dados: DadosDocumento
  criado_por: string
  criado_em: string
  atualizado_em: string
}

const RASCUNHOS = 'documentos_campo_rascunhos'

function erroDoRascunho(e: { code?: string; message?: string } | null): never {
  if (e?.code === 'PGRST205' || e?.code === '42P01') throw new Error('Para salvar rascunho, falta rodar a migração 0026 no Supabase.')
  throw new Error(e?.message ?? 'Erro desconhecido')
}

export async function listarRascunhos(): Promise<Rascunho[]> {
  const c = supa()
  if (!c) return (await db.select<Rascunho>(RASCUNHOS)).sort((a, b) => b.atualizado_em.localeCompare(a.atualizado_em))
  const { data, error } = await c.from(RASCUNHOS).select('*').order('atualizado_em', { ascending: false }).limit(200)
  if (error) return []
  return (data ?? []) as Rascunho[]
}

export async function lerRascunho(id: string): Promise<Rascunho | null> {
  const c = supa()
  if (!c) return (await db.select<Rascunho>(RASCUNHOS, { eq: { id } }))[0] ?? null
  const { data, error } = await c.from(RASCUNHOS).select('*').eq('id', id).maybeSingle()
  if (error) erroDoRascunho(error)
  return (data as Rascunho) ?? null
}

/** Cria (sem id) ou regrava (com id) o rascunho. Devolve o id. */
export async function salvarRascunho(r: {
  id?: string | null; tipo: TipoDocumento; dados: DadosDocumento; demandaId: string | null; tecnicoId: string | null; substituiId: string | null
  /** 0031: o rascunho é o documento de um chamado, pendurado nestas demandas. */
  chamado?: { demandaIds: string[] }
  /** 0032: o PDF do contrato. */
  pdfId?: string | null
}): Promise<string> {
  const linha: Record<string, unknown> = {
    tipo: r.tipo, dados: r.dados, demanda_id: r.demandaId, tecnico_id: r.tecnicoId, substitui_id: r.substituiId,
    atualizado_em: new Date().toISOString(),
  }
  // Só o chamado manda as colunas da 0031: o rascunho comum segue gravando sem ela.
  if (r.chamado) { linha.chamado = true; linha.demanda_ids = r.chamado.demandaIds }
  // Idem o contrato: só ele manda a coluna da 0032.
  if (r.pdfId) linha.pdf_id = r.pdfId
  const c = supa()
  if (!c) {
    if (r.id) { await db.update(RASCUNHOS, r.id, linha); return r.id }
    const [x] = await db.insert<{ id: string }>(RASCUNHOS, [{ ...linha, id: crypto.randomUUID(), criado_em: linha.atualizado_em }])
    return x.id
  }
  if (r.id) {
    const { error } = await c.from(RASCUNHOS).update(linha).eq('id', r.id)
    if (error) erroDoRascunho(error)
    return r.id
  }
  const { data, error } = await c.from(RASCUNHOS).insert(linha).select('id').single()
  if (error) erroDoRascunho(error)
  return (data as { id: string }).id
}

export async function apagarRascunho(id: string) {
  const c = supa()
  if (!c) { await db.remove(RASCUNHOS, id); return }
  const { error } = await c.from(RASCUNHOS).delete().eq('id', id)
  if (error) erroDoRascunho(error)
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
  /** 0026: a revisão, e se foi alterado (o link deixa de assinar). */
  revisao?: number
  substituido?: boolean
  correcao_tipo_anterior?: TipoDocumento | null
  /** 0028: a revisão é uma correção administrativa — a nota vai no papel. */
  correcao_motivo?: string | null
  correcao_por?: string | null
  correcao_em?: string | null
  cliente_nome: string | null
  cliente_cargo: string | null
  cliente_documento: string | null
  cliente_assinatura: string | null
  cliente_assinou_em: string | null
  /** 0032: o contrato em PDF (base64), quando o tipo é CONTRATO. */
  pdf_id?: string | null
  pdf?: string | null
  pdf_sha256?: string | null
  cliente_via?: 'tela' | 'link' | 'correcao' | null
  /** 0033: excluído pela Nova Opção — o link não assina mais. */
  excluido?: boolean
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

export function textoDoWhatsApp(doc: { numero: number; numero_base?: number | null; revisao?: number | null; tipo: TipoDocumento; dados: DadosDocumento; link_token: string }) {
  return `Olá! Segue o ${MODELOS[doc.tipo].titulo.toLowerCase()} ${numeroDoDocumento(doc)} da Nova Opção` +
    `${doc.dados.cliente ? ` (${doc.dados.cliente})` : ''} para sua assinatura: ${linkDeAssinatura(doc.link_token)}`
}

// ---------------------------------------------------------------- o cliente do CRM (0024)
export interface ClienteCrm {
  empresa_id: number
  nome: string
  razao_social: string | null
  documento: string | null
  endereco: string | null
  telefone: string | null
  contato: string | null
  contato_telefone: string | null
  codigo_sisloc: number | null
  sisloc_situacao: string | null
}

/** 14 dígitos é CNPJ, 11 é CPF; o resto sai como veio. */
export function formatarDocumento(d: string | null | undefined): string {
  const n = (d ?? '').replace(/\D/g, '')
  if (n.length === 14) return n.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (n.length === 11) return n.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return d ?? ''
}

/** O CRM guarda 5521999990000; o papel mostra (21) 99999-0000. */
export function formatarTelefone(t: string | null | undefined): string {
  const n = (t ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`
  return t ?? ''
}

/**
 * Procura o cliente no CRM: pelo que se digita (3 letras ou mais) ou pelo
 * cliente do card. Sem a 0024, ou no modo demonstração, devolve nada — o
 * documento continua se preenchendo à mão.
 */
export async function clientesDoCrm(p: { busca?: string; clienteId?: string | null }): Promise<ClienteCrm[]> {
  const c = supa()
  if (!p.clienteId && (p.busca ?? '').trim().length < 3) return []
  if (!c) {
    // Demonstração: duas empresas de mentira, para a busca aparecer na tela.
    const t = (p.busca ?? '').trim().toUpperCase()
    return CRM_DEMO.filter(e => !p.clienteId && [e.nome, e.razao_social ?? '', e.documento ?? ''].some(x => x.toUpperCase().includes(t)))
  }
  const { data, error } = await c.rpc('clientes_do_crm', { p_busca: p.busca ?? null, p_cliente: p.clienteId ?? null })
  if (error) return []
  return (data ?? []) as ClienteCrm[]
}

/** O que o cliente do CRM põe no papel. Só preenche o que está vazio, menos o nome. */
export function aplicarClienteCrm(d: DadosDocumento, c: ClienteCrm, sobrescrever = false): DadosDocumento {
  const vale = (atual: string, novo: string) => (sobrescrever || !atual.trim() ? novo || atual : atual)
  return {
    ...d,
    cliente: c.razao_social || c.nome,
    cnpj: vale(d.cnpj, formatarDocumento(c.documento)),
    endereco: vale(d.endereco, c.endereco ?? ''),
    fone: vale(d.fone, formatarTelefone(c.telefone)),
    contato: vale(d.contato, c.contato ?? ''),
    fone_contato: vale(d.fone_contato, formatarTelefone(c.contato_telefone)),
  }
}

const CRM_DEMO: ClienteCrm[] = [
  { empresa_id: 1, nome: 'CONSTRUTORA EXEMPLO', razao_social: 'CONSTRUTORA EXEMPLO LTDA', documento: '12345678000190',
    endereco: 'RUA DAS OBRAS, 100 - CENTRO - NOVA IGUAÇU - RJ', telefone: '552137734358', contato: 'MARCOS',
    contato_telefone: '5521970048485', codigo_sisloc: 1234, sisloc_situacao: 'Normal' },
  { empresa_id: 2, nome: 'OBRAS DO TESTE', razao_social: 'OBRAS DO TESTE ENGENHARIA LTDA', documento: '98765432000110',
    endereco: 'AV. BRASIL, 5000 - PENHA - RIO DE JANEIRO - RJ', telefone: null, contato: 'ANA', contato_telefone: '5521988887777',
    codigo_sisloc: 77, sisloc_situacao: 'Bloqueado' },
]

// ---------------------------------------------------------------- a nossa assinatura guardada (0025)
export interface AssinaturaGuardada {
  nome: string | null
  cargo: string | null
  documento: string | null
  assinatura: string | null
}

const CHAVE_DEMO_ASSINATURA = 'roteiros-assinatura-guardada'

/** A última que a pessoa guardou. Sem a 0025, nenhuma — assina na hora, como antes. */
export async function lerAssinaturaGuardada(usuarioId: string): Promise<AssinaturaGuardada | null> {
  const c = supa()
  if (!c) {
    try { return JSON.parse(localStorage.getItem(CHAVE_DEMO_ASSINATURA) ?? 'null') } catch { return null }
  }
  const { data, error } = await c.from('assinaturas_guardadas').select('nome, cargo, documento, assinatura')
    .eq('usuario_id', usuarioId).order('id', { ascending: false }).limit(1)
  if (error) return null
  const a = (data?.[0] ?? null) as AssinaturaGuardada | null
  return a?.assinatura ? a : null
}

/** Guarda (ou, com `assinatura` nula, esquece) a assinatura de quem está logado. */
export async function guardarAssinatura(a: AssinaturaGuardada): Promise<void> {
  const c = supa()
  if (!c) { localStorage.setItem(CHAVE_DEMO_ASSINATURA, JSON.stringify(a)); return }
  const { error } = await c.from('assinaturas_guardadas').insert({
    nome: a.nome?.trim() || null, cargo: a.cargo?.trim() || null, documento: a.documento?.trim() || null, assinatura: a.assinatura,
  })
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') throw new Error('Para guardar a assinatura, falta rodar a migração 0025 no Supabase.')
    throw new Error(error.message)
  }
}

/** O nome do PDF. Sem acento: com "ç" ou "ã" o navegador descarta o nome e salva como "download". */
export const nomeDoArquivo = (doc: { numero: number | null; numero_base?: number | null; revisao?: number | null; tipo: TipoDocumento; dados: DadosDocumento }) =>
  `${numeroDoc(doc.numero_base ?? doc.numero, doc.revisao)} ${MODELOS[doc.tipo].rotulo.replace(' (PDF)', '')} ${doc.dados.cliente}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) + '.pdf'

/** A linha que conta: tem equipamento ou patrimônio escrito. */
export const linhaPreenchida = (e: LinhaEquipamento) => !!(e.descricao.trim() || e.patrimonio.trim())

// ---------------------------------------------------------------- a correção administrativa (0028)
/**
 * Corrige os dados de um documento assinado SEM colher assinatura de novo: a
 * revisão nova leva as duas assinaturas da original, e o papel diz isso. Só o
 * escritório; o motivo é obrigatório. Devolve o id da revisão.
 */
export async function corrigirDocumento(originalId: string, dados: DadosDocumento, motivo: string, tipo?: TipoDocumento | null): Promise<string> {
  const c = supa()
  if (!c) {
    const [o] = await db.select<DocumentoCampo>('v_documentos_campo', { eq: { id: originalId } })
    const [r] = await db.insert<{ id: string }>('v_documentos_campo', [{
      ...o, id: crypto.randomUUID(), dados, substitui_id: originalId, numero_base: o.numero_base ?? o.numero,
      revisao: (o.revisao ?? 0) + 1, correcao_motivo: motivo, correcao_por: 'Demonstração', correcao_em: new Date().toISOString(),
      tipo: tipo ?? o.tipo, correcao_tipo_anterior: tipo && tipo !== o.tipo ? o.tipo : null,
      cliente_via: o.cliente_via ? 'correcao' : null, criado_em: new Date().toISOString(),
    }])
    await db.update('v_documentos_campo', originalId, { substituido_por_id: r.id })
    return r.id
  }
  // O tipo só vai quando muda: sem a 0030, a correção que não troca o tipo continua funcionando.
  const args: Record<string, unknown> = { p_original: originalId, p_dados: dados, p_motivo: motivo }
  if (tipo) args.p_tipo = tipo
  const { data, error } = await c.rpc('corrigir_documento_campo', args)
  if (error) {
    if (error.code === 'PGRST202') throw new Error(tipo
      ? 'Para trocar o tipo na correção, falta rodar a migração 0030 no Supabase.'
      : 'Para corrigir sem nova assinatura, falta rodar a migração 0028 no Supabase.')
    throw new Error((error.message ?? '').replace(/^.*?:\s*/, '') || 'Não foi possível corrigir.')
  }
  return data as string
}

// ---------------------------------------------------------------- o chamado (0031)
/** O tipo da demanda que o chamado abre na Fila, pelo documento que ele vai levar. */
export function tipoDaDemanda(t: TipoDocumento): Tipo {
  switch (t) {
    case 'MANUTENCAO_LOCAL': return 'MANUTENÇÃO'
    case 'RETIRADA_MANUTENCAO': return 'RETIRADA PARA ORÇAMENTO'
    case 'ENTRADA_MANUTENCAO': return 'RETIRADA PARA ORÇAMENTO'
    case 'ENTREGA_POS_MANUTENCAO': return 'RETORNO AO CLIENTE'
    case 'DEVOLUCAO': return 'DEVOLUÇÃO'
    case 'TROCA': return 'TROCA'
    case 'ENTREGA_LOCACAO': return 'LOCACAO'
    case 'CONTRATO': return 'LOCACAO'
  }
}

// ---------------------------------------------------------------- as categorias do chamado
/**
 * O chamado se abre por uma de quatro categorias — a palavra que o escritório
 * usa —, e cada uma é um ou mais tipos de documento. Manutenção é a única que
 * pede mais uma escolha: no local, retirada ou entrega depois do conserto.
 * A "entrada para manutenção" não entra: é o cliente que traz, não vai rota.
 */
export type CategoriaChamado = 'MANUTENCAO' | 'DEVOLUCAO' | 'TROCA' | 'CONTRATO'

export const CATEGORIAS_CHAMADO: { categoria: CategoriaChamado; rotulo: string; tipos: TipoDocumento[] }[] = [
  { categoria: 'MANUTENCAO', rotulo: 'Manutenção', tipos: ['MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_POS_MANUTENCAO'] },
  { categoria: 'DEVOLUCAO', rotulo: 'Devolução', tipos: ['DEVOLUCAO'] },
  { categoria: 'TROCA', rotulo: 'Troca', tipos: ['TROCA'] },
  { categoria: 'CONTRATO', rotulo: 'Contrato', tipos: ['ENTREGA_LOCACAO', 'CONTRATO'] },
]

/** A categoria do chamado pelo tipo do documento (a entrada para manutenção cai em Manutenção). */
export function categoriaDoChamado(t: TipoDocumento): CategoriaChamado {
  if (t === 'ENTRADA_MANUTENCAO') return 'MANUTENCAO'
  return CATEGORIAS_CHAMADO.find(c => c.tipos.includes(t))?.categoria ?? 'CONTRATO'
}

/** "Manutenção · no local", "Contrato · entrega de locação", "Devolução". */
export function rotuloDoChamado(t: TipoDocumento): string {
  const c = CATEGORIAS_CHAMADO.find(x => x.categoria === categoriaDoChamado(t))!
  if (c.categoria === 'MANUTENCAO') {
    const sub: Partial<Record<TipoDocumento, string>> = {
      MANUTENCAO_LOCAL: 'no local', RETIRADA_MANUTENCAO: 'retirada', ENTREGA_POS_MANUTENCAO: 'entrega após manutenção', ENTRADA_MANUTENCAO: 'entrada',
    }
    return `${c.rotulo} · ${sub[t]}`
  }
  if (c.categoria === 'CONTRATO') return t === 'CONTRATO' ? 'Contrato · contrato de locação (PDF)' : 'Contrato · comprovante de entrega'
  return c.rotulo
}

/** O tipo que o endereço pede (`?tipo=`), ou nulo se não for um tipo de chamado. */
export function tipoDoChamadoPedido(v: string | null): TipoDocumento | null {
  if (!v) return null
  const porCategoria = CATEGORIAS_CHAMADO.find(c => c.categoria === v.toUpperCase())
  if (porCategoria) return porCategoria.tipos[0]
  return CATEGORIAS_CHAMADO.some(c => c.tipos.includes(v as TipoDocumento)) ? v as TipoDocumento : null
}

// ---------------------------------------------------------------- o PDF do contrato (0032)
export interface PdfGuardado { id: string; nome: string | null; pdf: string; sha256: string | null }

const PDFS = 'documentos_campo_pdfs'

/** Guarda o PDF como veio (não se edita nem se apaga). Devolve o id. */
export async function guardarPdf(p: { base64: string; nome: string; sha256: string | null }): Promise<string> {
  const c = supa()
  if (!c) {
    const [x] = await db.insert<{ id: string }>(PDFS, [{ id: crypto.randomUUID(), nome: p.nome, pdf: p.base64, sha256: p.sha256, criado_em: new Date().toISOString() }])
    return x.id
  }
  const { data, error } = await c.from(PDFS).insert({ nome: p.nome, pdf: p.base64, sha256: p.sha256 }).select('id').single()
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') throw new Error('Para o contrato em PDF, falta rodar a migração 0032 no Supabase.')
    if (error.code === '23514') throw new Error('Este arquivo não é um PDF, ou passa de 10 MB.')
    erroDoBanco(error)
  }
  return (data as { id: string }).id
}

export async function lerPdf(id: string): Promise<PdfGuardado | null> {
  const c = supa()
  if (!c) return (await db.select<PdfGuardado>(PDFS, { eq: { id } }))[0] ?? null
  const { data, error } = await c.from(PDFS).select('id, nome, pdf, sha256').eq('id', id).maybeSingle()
  if (error) erroDoBanco(error)
  return (data as PdfGuardado) ?? null
}

// ---------------------------------------------------------------- excluir (0033)
/**
 * Excluir o documento aberto por engano. Não apaga: grava quem, quando e por
 * quê, e o documento sai das listas e do link. `excluir = false` desfaz.
 */
export async function excluirDocumento(documentoId: string, motivo: string, nome: string, excluir = true) {
  const c = supa()
  if (!c) {
    await db.update('v_documentos_campo', documentoId, excluir
      ? { excluido_em: new Date().toISOString(), excluido_motivo: motivo.trim(), excluido_por: nome }
      : { excluido_em: null, excluido_motivo: null, excluido_por: null })
    return
  }
  const { error } = await c.from('documentos_campo_exclusoes').insert({
    documento_id: documentoId, excluido: excluir, motivo: motivo.trim(), excluido_nome: nome || null,
  })
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') throw new Error('Para excluir documento, falta rodar a migração 0033 no Supabase.')
    if (error.code === '42501') throw new Error('O documento que o cliente já assinou só o escritório exclui.')
    if (error.code === '23514') throw new Error('Diga o motivo (ao menos 3 letras).')
    erroDoBanco(error)
  }
}

// ---------------------------------------------------------------- o valor da locação
export type PeriodoLocacao = 'DIA' | 'SEMANA' | 'QUINZENA' | 'MES'
export const PERIODOS: Record<PeriodoLocacao, string> = { DIA: 'por dia', SEMANA: 'por semana', QUINZENA: 'por quinzena', MES: 'por mês' }

/** "1.234,56", "350", "R$ 80,5" → número; vazio ou ilegível → null. */
export function valorEmNumero(v: string | null | undefined): number | null {
  const t = String(v ?? '').replace(/[^\d.,-]/g, '')
  if (!t) return null
  // Com vírgula, ela é o decimal e o ponto é milhar. Sem vírgula, "2.500" e
  // "1.200.000" são milhar (grupos de três); "350.50" é decimal.
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.')
    : /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t)
  return Number.isFinite(n) ? n : null
}

export const moeda = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** O total de uma linha: quantidade × valor da unidade. Sem valor, null. */
export function totalDaLinha(e: LinhaEquipamento): number | null {
  const v = valorEmNumero(e.valor)
  if (v == null) return null
  return (valorEmNumero(e.qtde) ?? 1) * v
}

/** O total da locação no período: a soma das linhas com valor. Nenhuma com valor → null. */
export function totalDaLocacao(linhas: LinhaEquipamento[]): number | null {
  const ts = linhas.filter(linhaPreenchida).map(totalDaLinha).filter((x): x is number => x != null)
  return ts.length ? ts.reduce((a, b) => a + b, 0) : null
}
