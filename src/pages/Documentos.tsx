// Documentos — o comprovante de campo quando o Sisloc está fora do ar (0023).
//
// Três vistas numa tela: a LISTA (o que foi emitido, o que espera a assinatura
// do cliente e o que falta lançar no Sisloc), o NOVO documento (do card do
// roteiro ou do zero, no computador do comercial) e o documento ABERTO, de
// onde se imprime, se manda o link ao cliente e se marca lançado.
//
// Duas assinaturas: a nossa, de quem emite, sempre na tela; a do cliente, na
// tela na hora ou pelo link, que ele abre no celular sem login. Assinado, não
// se edita — errou, faz outro.
import { AlertTriangle, ArrowLeft, Building2, CheckCircle2, Copy, FilePlus2, FileSignature, Link2, MessageCircle, Plus, Printer, RefreshCw, Trash2, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useData } from '../hooks/useData'
import { useToast } from '../hooks/useToast'
import { usePrint } from '../components/Print'
import { AssinaturaPad } from '../components/AssinaturaPad'
import { BotoesPdf } from '../components/BotoesPdf'
import { FolhaDocumento, FolhaNaTela } from '../components/FolhaDocumento'
import { Botao, Campo, Carregando, Input, Textarea, Vazio, cx } from '../components/ui'
import { PAPEL_LABEL } from '../lib/status'
import {
  MODELOS, TIPOS_DOCUMENTO, aplicarClienteCrm, assinarNaTela, clientesDoCrm, formatarDocumento, guardarAssinatura,
  lerAssinaturaGuardada, nomeDoArquivo, type AssinaturaGuardada, dadosDosCards, dadosVazios, dataHora, emitirDocumento, linhaVazia,
  linkDeAssinatura, listarDocumentos, lerDocumento, marcarLancado, numeroDoc, textoDoWhatsApp, tipoDoCard,
  type AssinaturaPessoa, type ClienteCrm, type DadosDocumento, type DocumentoCampo, type TipoDocumento,
} from '../lib/documentos'
import type { Demanda } from '../lib/types'

type Situacao = 'todos' | 'aguardando' | 'assinados' | 'a_lancar'

export function Documentos() {
  const [busca] = useSearchParams()
  const nav = useNavigate()
  const ver = busca.get('ver')
  const novo = busca.get('novo') === '1'
  const [lista, setLista] = useState<DocumentoCampo[] | null>(null)
  const [falha, setFalha] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    try { setLista(await listarDocumentos()); setFalha(null) }
    catch (e) { setFalha(e instanceof Error ? e.message : String(e)) }
  }, [])
  useEffect(() => { carregar() }, [carregar])
  // O cliente assina pelo link no celular dele: a lista confere sozinha.
  useEffect(() => { const t = setInterval(carregar, 20000); return () => clearInterval(t) }, [carregar])

  if (novo) return <NovoDocumento lista={lista ?? []} onSalvo={id => { carregar(); nav(`/documentos?ver=${id}`, { replace: true }) }} />
  if (ver) return <DocumentoAberto id={ver} onMudou={carregar} />
  return <Lista lista={lista} falha={falha} onAtualizar={carregar} />
}

// ---------------------------------------------------------------- lista
function Lista({ lista, falha, onAtualizar }: { lista: DocumentoCampo[] | null; falha: string | null; onAtualizar(): void }) {
  const nav = useNavigate()
  const [situacao, setSituacao] = useState<Situacao>('todos')
  const [termo, setTermo] = useState('')

  const conta = useMemo(() => {
    const l = lista ?? []
    return {
      todos: l.length,
      aguardando: l.filter(d => !d.cliente_assinou_em).length,
      assinados: l.filter(d => d.cliente_assinou_em).length,
      a_lancar: l.filter(d => d.cliente_assinou_em && !d.lancado_no_sisloc).length,
    }
  }, [lista])

  const filtrados = useMemo(() => {
    const t = termo.trim().toUpperCase()
    return (lista ?? []).filter(d =>
      (situacao === 'todos'
        || (situacao === 'aguardando' && !d.cliente_assinou_em)
        || (situacao === 'assinados' && d.cliente_assinou_em)
        || (situacao === 'a_lancar' && d.cliente_assinou_em && !d.lancado_no_sisloc))
      && (!t || [numeroDoc(d.numero), d.dados.cliente, d.dados.referencia, d.nosso_nome, d.cliente_nome,
        ...d.dados.equipamentos.map(e => `${e.descricao} ${e.patrimonio}`)].some(x => (x ?? '').toUpperCase().includes(t))))
  }, [lista, situacao, termo])

  const chips: [Situacao, string][] = [['todos', 'Todos'], ['aguardando', 'Esperando o cliente'], ['assinados', 'Assinados'], ['a_lancar', 'A lançar no Sisloc']]

  return (
    <div className="mx-auto max-w-5xl px-3 pb-16 pt-4 sm:px-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Documentos</h1>
          <p className="mt-0.5 max-w-2xl text-[13px] text-slate-500">
            Comprovantes de devolução, manutenção no local, retirada para manutenção e entrega de locação — para quando o
            Sisloc está fora do ar. Nossa assinatura e a do cliente, na tela ou por link.
          </p>
        </div>
        <div className="flex gap-2">
          <Botao onClick={onAtualizar}><RefreshCw size={14} />Atualizar</Botao>
          <Botao variante="primario" onClick={() => nav('/documentos?novo=1')}><FilePlus2 size={15} />Novo documento</Botao>
        </div>
      </div>

      {falha && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-[13px] text-red-800 ring-1 ring-red-200">{falha}</p>}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {chips.map(([k, r]) => (
          <button key={k} onClick={() => setSituacao(k)}
            className={cx('toque rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 transition',
              situacao === k ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}>
            {r} <span className="ml-1 tabular-nums opacity-70">{conta[k]}</span>
          </button>
        ))}
        <Input value={termo} onChange={e => setTermo(e.target.value)} placeholder="Buscar cliente, OM, patrimônio, número…" className="ml-auto w-full sm:w-72" />
      </div>

      {lista === null && !falha ? <Carregando /> : filtrados.length === 0 ? (
        <div className="mt-4"><Vazio titulo="Nenhum documento aqui" texto="Use “Novo documento”, ou o botão Documento no card do Meu roteiro." /></div>
      ) : (
        <ul className="mt-4 space-y-2">
          {filtrados.map(d => (
            <li key={d.id}>
              <button onClick={() => nav(`/documentos?ver=${d.id}`)}
                className="w-full rounded-xl bg-white px-4 py-3 text-left shadow-sm ring-1 ring-slate-200 transition hover:ring-brand-300">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-[12.5px] font-bold text-brand-700">{numeroDoc(d.numero)}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">{MODELOS[d.tipo].rotulo}</span>
                  <Situacao d={d} />
                  <span className="ml-auto text-[11.5px] text-slate-400">{dataHora(d.criado_em)}</span>
                </div>
                <div className="mt-1 truncate text-[14px] font-semibold text-slate-800">{d.dados.cliente || '—'}</div>
                <div className="mt-0.5 truncate text-[12px] text-slate-500">
                  {d.dados.referencia && <>{MODELOS[d.tipo].rotuloReferencia} {d.dados.referencia} · </>}
                  {d.dados.equipamentos.map(e => [e.descricao, e.patrimonio].filter(Boolean).join(' ')).filter(Boolean).join(' · ')}
                  {' · '}por {d.nosso_nome}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Situacao({ d }: { d: DocumentoCampo }) {
  if (!d.cliente_assinou_em) return <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">Esperando o cliente</span>
  if (d.lancado_no_sisloc) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">Lançado no Sisloc</span>
  return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200">Assinado{d.cliente_via === 'link' ? ' pelo link' : ''}</span>
}

// ---------------------------------------------------------------- novo documento
function NovoDocumento({ lista, onSalvo }: { lista: DocumentoCampo[]; onSalvo(id: string): void }) {
  const nav = useNavigate()
  const local = useLocation()
  const { usuario } = useAuth()
  const { tecnicoPorId } = useData()
  const { toast, erro } = useToast()

  // Os cards vêm do Meu roteiro pelo estado da navegação.
  const cards = ((local.state as { cards?: Demanda[] } | null)?.cards ?? []) as Demanda[]
  const tecnicoId = usuario?.perfil.papel === 'TECNICO' ? usuario.perfil.tecnico_id : (cards[0]?.tecnico_id ?? null)
  const tecnico = tecnicoPorId(usuario?.perfil.papel === 'TECNICO' ? usuario.perfil.tecnico_id : null)

  const [tipo, setTipo] = useState<TipoDocumento>(() => cards.length ? tipoDoCard(cards[0].tipo) : 'ENTREGA_LOCACAO')
  const [dados, setDados] = useState<DadosDocumento>(() => cards.length ? dadosDosCards(cards) : dadosVazios())
  const [nosso, setNosso] = useState({
    nome: tecnico?.nome ?? usuario?.perfil.nome ?? '',
    cargo: usuario?.perfil.papel === 'TECNICO' ? 'Técnico' : (usuario?.perfil.papel ? PAPEL_LABEL[usuario.perfil.papel] : ''),
    documento: '',
  })
  const [nossaAss, setNossaAss] = useState<{ png: string | null; em: string | null }>({ png: null, em: null })
  // A nossa assinatura guardada (0025): assina uma vez, os próximos já saem assinados.
  const [guardada, setGuardada] = useState<AssinaturaGuardada | null>(null)
  const [usarGuardada, setUsarGuardada] = useState(false)
  const [guardar, setGuardar] = useState(true)
  useEffect(() => {
    if (!usuario) return
    let vivo = true
    lerAssinaturaGuardada(usuario.id).then(g => {
      if (!vivo || !g) return
      setGuardada(g)
      setUsarGuardada(true)
      setNosso(n => ({ nome: g.nome || n.nome, cargo: g.cargo || n.cargo, documento: g.documento || n.documento }))
    })
    return () => { vivo = false }
  }, [usuario])
  const nossaPng = usarGuardada ? guardada?.assinatura ?? null : nossaAss.png
  const [modoCliente, setModoCliente] = useState<'tela' | 'link'>('tela')
  const [cliente, setCliente] = useState({ nome: '', cargo: '', documento: '' })
  const [clienteAss, setClienteAss] = useState<{ png: string | null; em: string | null }>({ png: null, em: null })
  const [salvando, setSalvando] = useState(false)

  // ---- o cliente do CRM (0024): o do card se acha sozinho; o resto, pela busca
  const [doCrm, setDoCrm] = useState<ClienteCrm | null>(null)
  const [achados, setAchados] = useState<ClienteCrm[]>([])
  const [buscandoCrm, setBuscandoCrm] = useState(false)
  const [mostrarAchados, setMostrarAchados] = useState(false)
  const clienteDoCard = cards[0]?.cliente_id ?? null
  useEffect(() => {
    let vivo = true
    const nome = cards[0]?.cliente_nome ?? ''
    ;(async () => {
      let r = clienteDoCard ? await clientesDoCrm({ clienteId: clienteDoCard }) : []
      if (!r.length && nome.trim().length >= 3) {
        r = (await clientesDoCrm({ busca: nome })).filter(c => [c.nome, c.razao_social].some(x => (x ?? '').trim().toUpperCase() === nome.trim().toUpperCase()))
      }
      if (vivo && r.length === 1) { setDoCrm(r[0]); setDados(d => aplicarClienteCrm(d, r[0])) }
    })()
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteDoCard])
  const termoCliente = dados.cliente
  useEffect(() => {
    if (!mostrarAchados || termoCliente.trim().length < 3) { setAchados([]); return }
    let vivo = true
    setBuscandoCrm(true)
    const t = setTimeout(async () => {
      const r = await clientesDoCrm({ busca: termoCliente })
      if (vivo) { setAchados(r); setBuscandoCrm(false) }
    }, 300)
    return () => { vivo = false; clearTimeout(t) }
  }, [termoCliente, mostrarAchados])
  const escolherDoCrm = (c: ClienteCrm) => {
    setDoCrm(c)
    setDados(d => aplicarClienteCrm(d, c, true))
    setMostrarAchados(false)
    setAchados([])
  }

  const m = MODELOS[tipo]
  const set = <K extends keyof DadosDocumento>(k: K, v: DadosDocumento[K]) => setDados(d => ({ ...d, [k]: v }))
  const setEq = (i: number, k: keyof DadosDocumento['equipamentos'][number], v: string) =>
    setDados(d => ({ ...d, equipamentos: d.equipamentos.map((e, j) => (j === i ? { ...e, [k]: v } : e)) }))

  // O último documento do mesmo cliente: CNPJ, endereço e contato não se digitam duas vezes.
  const anterior = useMemo(() => {
    const c = dados.cliente.trim().toUpperCase()
    return c ? lista.find(d => d.dados.cliente.trim().toUpperCase() === c) : undefined
  }, [lista, dados.cliente])

  const falta: string[] = []
  if (!dados.cliente.trim()) falta.push('o cliente')
  if (!dados.equipamentos.some(e => e.descricao.trim() || e.patrimonio.trim())) falta.push('ao menos um equipamento')
  if (!nosso.nome.trim()) falta.push('o nosso nome')
  if (!nossaPng) falta.push('a nossa assinatura')
  if (modoCliente === 'tela' && !cliente.nome.trim()) falta.push('o nome de quem assina pelo cliente')
  if (modoCliente === 'tela' && !clienteAss.png) falta.push('a assinatura do cliente')

  const salvar = async () => {
    if (!usuario || falta.length) return
    setSalvando(true)
    try {
      const limpos: DadosDocumento = { ...dados, equipamentos: dados.equipamentos.filter(e => e.descricao.trim() || e.patrimonio.trim()) }
      const pessoaNossa: AssinaturaPessoa = {
        ...nosso, assinatura: nossaPng!, em: usarGuardada ? new Date().toISOString() : nossaAss.em!,
      }
      const pessoaCliente: AssinaturaPessoa | null = modoCliente === 'tela'
        ? { ...cliente, assinatura: clienteAss.png!, em: clienteAss.em! } : null
      const id = await emitirDocumento({
        tipo, dados: limpos, demandaId: cards[0]?.id ?? null, tecnicoId: tecnicoId ?? null,
        nosso: pessoaNossa, cliente: pessoaCliente, usuarioId: usuario.id,
      })
      // Guardar não pode derrubar o documento, que já está salvo: vira aviso.
      const mudou = !guardada || guardada.assinatura !== nossaPng || guardada.nome !== nosso.nome
        || (guardada.cargo ?? '') !== nosso.cargo || (guardada.documento ?? '') !== nosso.documento
      if ((usarGuardada || guardar) && mudou) {
        await guardarAssinatura({ ...nosso, assinatura: nossaPng! }).catch(e => toast(e instanceof Error ? e.message : String(e), 'info'))
      }
      toast(modoCliente === 'tela' ? 'Documento salvo e assinado.' : 'Documento salvo. Agora mande o link ao cliente.')
      onSalvo(id)
    } catch (e) { erro(e) } finally { setSalvando(false) }
  }

  const [vendoPrevia, setVendoPrevia] = useState(false)
  const folhaPrevia = (
    <FolhaDocumento tipo={tipo} numero={null} dados={dados} emitidoEm={null} rascunho
      nosso={{ ...nosso, assinatura: nossaPng, em: usarGuardada ? new Date().toISOString() : nossaAss.em }}
      cliente={modoCliente === 'tela' ? { ...cliente, assinatura: clienteAss.png, em: clienteAss.em } : { nome: null, cargo: null, documento: null, assinatura: null, em: null }} />
  )

  return (
    <div className="mx-auto max-w-3xl px-3 pb-32 pt-3 sm:px-4">
      <button onClick={() => nav(-1)} className="toque inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15} />Voltar</button>
      <h1 className="mt-1 text-xl font-bold text-slate-900">Novo documento</h1>
      {cards.length > 0 && <p className="text-[12.5px] text-slate-500">Preenchido a partir do card do roteiro — confira e complete.</p>}

      <Bloco titulo="1. Qual documento">
        <div className="grid grid-cols-2 gap-2">
          {TIPOS_DOCUMENTO.map(t => (
            <button key={t} type="button" onClick={() => setTipo(t)}
              className={cx('toque rounded-xl px-3 py-2 text-left text-[13px] font-bold ring-1 transition',
                tipo === t ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>
              {MODELOS[t].rotulo}
            </button>
          ))}
        </div>
      </Bloco>

      <Bloco titulo="2. Cliente e local">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo={m.rotuloReferencia === 'CONTRATO' ? 'Contrato / OS' : m.rotuloReferencia === 'FICHA' ? 'Ficha / OM' : 'Nº da OM'}>
            <Input value={dados.referencia} onChange={e => set('referencia', e.target.value)} placeholder={m.rotuloReferencia === 'FICHA' ? '001429/26' : '041803'} />
          </Campo>
          <Campo rotulo="Data prevista"><Input type="date" value={dados.data_prevista} onChange={e => set('data_prevista', e.target.value)} /></Campo>
          <div className="relative sm:col-span-2">
            <Campo rotulo="Cliente * — busca no CRM por nome, CNPJ ou código do Sisloc">
              <Input value={dados.cliente} autoComplete="off"
                onChange={e => { set('cliente', e.target.value); setDoCrm(null); setMostrarAchados(true) }}
                onFocus={() => setMostrarAchados(true)}
                onBlur={() => setTimeout(() => setMostrarAchados(false), 200)}
                placeholder="Digite 3 letras do cliente, o CNPJ ou o código do Sisloc" />
            </Campo>
            {mostrarAchados && (achados.length > 0 || buscandoCrm) && (
              <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl bg-white shadow-lg ring-1 ring-slate-200">
                {buscandoCrm && !achados.length && <li className="px-3 py-2 text-[12.5px] text-slate-500">Procurando no CRM…</li>}
                {achados.map(c => (
                  <li key={c.empresa_id}>
                    <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => escolherDoCrm(c)}
                      className="w-full px-3 py-2 text-left hover:bg-brand-50">
                      <div className="truncate text-[13px] font-semibold text-slate-800">{c.razao_social || c.nome}</div>
                      <div className="truncate text-[11.5px] text-slate-500">
                        {[c.razao_social && c.nome !== c.razao_social ? c.nome : null, formatarDocumento(c.documento), c.endereco,
                          c.codigo_sisloc ? `Sisloc ${c.codigo_sisloc}` : null].filter(Boolean).join(' · ')}
                        {c.sisloc_situacao && c.sisloc_situacao !== 'Normal' && <b className="ml-1 text-red-700">{c.sisloc_situacao}</b>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {doCrm && (
              <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-emerald-800">
                <Building2 size={13} />Dados do CRM{doCrm.codigo_sisloc ? ` · Sisloc ${doCrm.codigo_sisloc}` : ''} — confira e complete.
                {doCrm.sisloc_situacao && /bloq|alerta/i.test(doCrm.sisloc_situacao) && (
                  <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 font-bold text-red-700 ring-1 ring-red-200"><AlertTriangle size={12} />{doCrm.sisloc_situacao} no Sisloc</span>
                )}
              </p>
            )}
          </div>
          {anterior && !dados.cnpj && (
            <button type="button" onClick={() => setDados(d => ({ ...d, endereco: d.endereco || anterior.dados.endereco, cnpj: anterior.dados.cnpj, fone: anterior.dados.fone, contato: d.contato || anterior.dados.contato, fone_contato: d.fone_contato || anterior.dados.fone_contato, obra: d.obra || anterior.dados.obra }))}
              className="sm:col-span-2 rounded-lg bg-brand-50 px-3 py-2 text-left text-[12.5px] font-semibold text-brand-800 ring-1 ring-brand-100 hover:bg-brand-100">
              Usar CNPJ, endereço e contato do último documento deste cliente ({numeroDoc(anterior.numero)})
            </button>
          )}
          <Campo rotulo="Endereço" className="sm:col-span-2"><Input value={dados.endereco} onChange={e => set('endereco', e.target.value)} /></Campo>
          <Campo rotulo="CNPJ"><Input value={dados.cnpj} onChange={e => set('cnpj', e.target.value)} inputMode="numeric" /></Campo>
          <Campo rotulo="Fone"><Input value={dados.fone} onChange={e => set('fone', e.target.value)} inputMode="tel" /></Campo>
          <Campo rotulo={m.rotuloLocal} className="sm:col-span-2"><Input value={dados.local} onChange={e => set('local', e.target.value)} /></Campo>
          <Campo rotulo="Obra"><Input value={dados.obra} onChange={e => set('obra', e.target.value)} /></Campo>
          {(tipo === 'MANUTENCAO_LOCAL' || tipo === 'RETIRADA_MANUTENCAO' || tipo === 'ENTREGA_LOCACAO') && (
            <Campo rotulo="Contrato de locação"><Input value={dados.contrato} onChange={e => set('contrato', e.target.value)} placeholder="001468/24" /></Campo>
          )}
          <Campo rotulo="Contato"><Input value={dados.contato} onChange={e => set('contato', e.target.value)} /></Campo>
          <Campo rotulo="Fone do contato"><Input value={dados.fone_contato} onChange={e => set('fone_contato', e.target.value)} inputMode="tel" /></Campo>
        </div>
      </Bloco>

      <Bloco titulo="3. Equipamentos">
        <div className="space-y-2">
          {dados.equipamentos.map((e, i) => (
            <div key={i} className="grid grid-cols-[4rem_4rem_1fr_auto] gap-2 rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200 sm:grid-cols-[4rem_4rem_6rem_1fr_9rem_auto]">
              <Input value={e.qtde} onChange={x => setEq(i, 'qtde', x.target.value)} inputMode="decimal" aria-label="Quantidade" />
              <Input value={e.un} onChange={x => setEq(i, 'un', x.target.value)} aria-label="Unidade" />
              <Input value={e.codigo} onChange={x => setEq(i, 'codigo', x.target.value)} placeholder="Código" className="hidden sm:block" />
              <Input value={e.descricao} onChange={x => setEq(i, 'descricao', x.target.value)} placeholder="Equipamento" />
              <Input value={e.patrimonio} onChange={x => setEq(i, 'patrimonio', x.target.value.toUpperCase())} placeholder="Patrimônio" className="col-span-3 sm:col-span-1" />
              <button type="button" onClick={() => setDados(d => ({ ...d, equipamentos: d.equipamentos.filter((_, j) => j !== i) }))}
                className="flex items-center justify-center rounded-lg px-2 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Tirar"><Trash2 size={15} /></button>
            </div>
          ))}
          <Botao type="button" onClick={() => setDados(d => ({ ...d, equipamentos: [...d.equipamentos, linhaVazia()] }))}><Plus size={14} />Mais um equipamento</Botao>
        </div>
      </Bloco>

      <Bloco titulo={m.manutencao ? '4. Manutenção' : '4. Observações'}>
        {m.manutencao ? (
          <div className="grid gap-3">
            <Campo rotulo="Relato do cliente"><Input value={dados.relato} onChange={e => set('relato', e.target.value)} placeholder="DEFEITO: NÃO INFORMADO." /></Campo>
            <Campo rotulo="Problema encontrado"><Input value={dados.problema} onChange={e => set('problema', e.target.value)} placeholder="Equipamento não apresentou defeito" /></Campo>
            <Campo rotulo="Observações técnicas"><Textarea rows={3} value={dados.observacoes} onChange={e => set('observacoes', e.target.value)} /></Campo>
          </div>
        ) : (
          <Textarea rows={4} value={dados.observacoes} onChange={e => set('observacoes', e.target.value)} placeholder="Solicitante, estado do equipamento, acessórios…" />
        )}
      </Bloco>

      <Bloco titulo="5. Nossa assinatura">
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Nome *"><Input value={nosso.nome} onChange={e => setNosso(n => ({ ...n, nome: e.target.value }))} /></Campo>
          <Campo rotulo="Cargo"><Input value={nosso.cargo} onChange={e => setNosso(n => ({ ...n, cargo: e.target.value }))} /></Campo>
          <Campo rotulo="Documento"><Input value={nosso.documento} onChange={e => setNosso(n => ({ ...n, documento: e.target.value }))} placeholder="matrícula, RG ou CPF" /></Campo>
        </div>
        {usarGuardada && guardada?.assinatura ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="flex h-[110px] min-w-[220px] flex-1 items-center justify-center rounded-xl bg-[#ffffff] ring-1 ring-[#cbd5e1]">
              <img src={guardada.assinatura} alt="Sua assinatura guardada" className="max-h-[96px] max-w-full object-contain" />
            </div>
            <div className="text-[12.5px] text-slate-600">
              <p className="font-semibold text-emerald-700">Sua assinatura guardada vai neste documento.</p>
              <Botao type="button" className="mt-1.5" onClick={() => { setUsarGuardada(false); setNossaAss({ png: null, em: null }) }}>Assinar de novo</Botao>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-3"><AssinaturaPad onChange={(png, em) => setNossaAss({ png, em })} /></div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-[12.5px] text-slate-600">
                <input type="checkbox" checked={guardar} onChange={e => setGuardar(e.target.checked)} />
                Guardar minha assinatura para os próximos documentos
              </label>
              {guardada?.assinatura && <button type="button" onClick={() => setUsarGuardada(true)} className="text-[12.5px] font-semibold text-brand-700 hover:underline">Usar a guardada</button>}
            </div>
          </>
        )}
      </Bloco>

      <Bloco titulo="6. Assinatura do cliente">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setModoCliente('tela')}
            className={cx('toque flex items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold ring-1', modoCliente === 'tela' ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200')}>
            <FileSignature size={15} />Assinar agora, na tela
          </button>
          <button type="button" onClick={() => setModoCliente('link')}
            className={cx('toque flex items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold ring-1', modoCliente === 'link' ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200')}>
            <Link2 size={15} />Mandar link ao cliente
          </button>
        </div>
        {modoCliente === 'tela' ? (
          <div className="mt-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Campo rotulo="Nome de quem assina *"><Input value={cliente.nome} onChange={e => setCliente(c => ({ ...c, nome: e.target.value }))} /></Campo>
              <Campo rotulo="Cargo"><Input value={cliente.cargo} onChange={e => setCliente(c => ({ ...c, cargo: e.target.value }))} placeholder="Almoxarifado" /></Campo>
              <Campo rotulo="Documento"><Input value={cliente.documento} onChange={e => setCliente(c => ({ ...c, documento: e.target.value }))} placeholder="RG ou CPF" /></Campo>
            </div>
            <div className="mt-3"><AssinaturaPad onChange={(png, em) => setClienteAss({ png, em })} /></div>
          </div>
        ) : (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2.5 text-[12.5px] text-slate-600 ring-1 ring-slate-200">
            Ao salvar, o documento abre com o link e o botão do WhatsApp. O cliente abre no celular dele, confere o documento e
            assina com o dedo — sem login. O link vale 15 dias e assina uma vez só.
          </p>
        )}
      </Bloco>

      {vendoPrevia && (
        <section className="mt-4">
          <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wider text-slate-500">Prévia do documento</h2>
          <FolhaNaTela>{folhaPrevia}</FolhaNaTela>
        </section>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-3 py-2.5 pb-[calc(0.625rem+var(--safe-bottom))] backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
          <span title={falta.join(', ')} className="min-w-0 flex-1 truncate text-[12px] text-slate-500">{falta.length ? `Falta ${falta.join(', ')}.` : 'Pronto para salvar.'}</span>
          <Botao type="button" onClick={() => setVendoPrevia(v => !v)}><Printer size={14} />{vendoPrevia ? 'Fechar a prévia' : 'Pré-visualizar'}</Botao>
          <Botao type="button" variante="sucesso" disabled={!!falta.length || salvando} onClick={salvar}>
            <CheckCircle2 size={15} />{salvando ? 'Salvando…' : modoCliente === 'tela' ? 'Salvar assinado' : 'Salvar e gerar o link'}
          </Botao>
        </div>
      </div>
    </div>
  )
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200">
      <h2 className="mb-2.5 text-[12px] font-bold uppercase tracking-wider text-slate-500">{titulo}</h2>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------- documento aberto
function DocumentoAberto({ id, onMudou }: { id: string; onMudou(): void }) {
  const nav = useNavigate()
  const { usuario } = useAuth()
  const { toast, erro } = useToast()
  const { imprimir } = usePrint()
  const [doc, setDoc] = useState<DocumentoCampo | null | undefined>(undefined)
  const [assinando, setAssinando] = useState(false)

  const carregar = useCallback(async () => {
    try { setDoc(await lerDocumento(id)) } catch (e) { erro(e); setDoc(null) }
  }, [id, erro])
  useEffect(() => { carregar() }, [carregar])
  // Esperando o cliente assinar pelo link: confere a cada 10 s.
  useEffect(() => {
    if (!doc || doc.cliente_assinou_em) return
    const t = setInterval(carregar, 10000)
    return () => clearInterval(t)
  }, [doc, carregar])

  if (doc === undefined) return <Carregando />
  if (doc === null) return <div className="mx-auto max-w-lg px-4 py-8"><Vazio titulo="Documento não encontrado" /></div>

  const papel = usuario?.perfil.papel
  const escritorio = papel === 'ADMIN' || papel === 'PCM' || papel === 'COMERCIAL' || papel === 'EXPEDICAO'
  const link = linkDeAssinatura(doc.link_token)
  const folha = (
    <FolhaDocumento tipo={doc.tipo} numero={doc.numero} dados={doc.dados} emitidoEm={doc.criado_em}
      nosso={{ nome: doc.nosso_nome, cargo: doc.nosso_cargo, documento: doc.nosso_documento, assinatura: doc.nossa_assinatura, em: doc.nosso_assinou_em }}
      cliente={{ nome: doc.cliente_nome, cargo: doc.cliente_cargo, documento: doc.cliente_documento, assinatura: doc.cliente_assinatura, em: doc.cliente_assinou_em }} />
  )

  const lancar = async (sim: boolean) => {
    try { await marcarLancado(doc.id, sim, usuario!.id); toast(sim ? 'Marcado como lançado no Sisloc.' : 'Desfeito.'); carregar(); onMudou() } catch (e) { erro(e) }
  }

  return (
    <div className="mx-auto max-w-5xl px-3 pb-16 pt-3 sm:px-4">
      <button onClick={() => nav('/documentos')} className="toque inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15} />Documentos</button>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold text-slate-900">{numeroDoc(doc.numero)} · {MODELOS[doc.tipo].rotulo}</h1>
        <Situacao d={doc} />
      </div>

      <div className="mt-3 flex flex-wrap gap-2 print:hidden">
        <BotoesPdf folha={folha} nome={nomeDoArquivo(doc)} chave={doc.cliente_assinou_em ?? 'sem'}
          texto={`${MODELOS[doc.tipo].titulo} ${numeroDoc(doc.numero)} — Nova Opção`} />
        <Botao onClick={() => imprimir(folha)}><Printer size={14} />Imprimir</Botao>
        {!doc.cliente_assinou_em && (
          <>
            <Botao onClick={() => setAssinando(true)}><FileSignature size={14} />Cliente assina na tela</Botao>
            <Botao onClick={async () => { try { await navigator.clipboard.writeText(link); toast('Link copiado.') } catch { window.prompt('Copie o link:', link) } }}><Copy size={14} />Copiar link</Botao>
            <a href={`https://wa.me/?text=${encodeURIComponent(textoDoWhatsApp(doc))}`} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700">
              <MessageCircle size={14} />Enviar no WhatsApp
            </a>
          </>
        )}
        {escritorio && doc.cliente_assinou_em && (doc.lancado_no_sisloc
          ? <Botao onClick={() => lancar(false)}><Undo2 size={14} />Desfazer “lançado no Sisloc”</Botao>
          : <Botao variante="sucesso" onClick={() => lancar(true)}><CheckCircle2 size={14} />Marcar lançado no Sisloc</Botao>)}
        <Botao onClick={() => nav('/documentos?novo=1', { state: { cards: [] } })}><Plus size={14} />Outro documento</Botao>
      </div>

      {!doc.cliente_assinou_em && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 ring-1 ring-amber-200">
          Falta a assinatura do cliente. Mande o link (<span className="break-all font-mono">{link}</span>) ou colha na tela. Esta página
          confere sozinha e mostra quando ele assinar.
        </p>
      )}

      {assinando && (
        <AssinarNaTela onCancelar={() => setAssinando(false)} onAssinar={async a => {
          try { await assinarNaTela(doc.id, a, usuario!.id); toast('Assinatura do cliente registrada.'); setAssinando(false); carregar(); onMudou() } catch (e) { erro(e) }
        }} />
      )}

      <div className="mt-4"><FolhaNaTela>{folha}</FolhaNaTela></div>
    </div>
  )
}

function AssinarNaTela({ onCancelar, onAssinar }: { onCancelar(): void; onAssinar(a: AssinaturaPessoa): Promise<void> }) {
  const [p, setP] = useState({ nome: '', cargo: '', documento: '' })
  const [ass, setAss] = useState<{ png: string | null; em: string | null }>({ png: null, em: null })
  const [enviando, setEnviando] = useState(false)
  return (
    <section className="mt-3 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-brand-200">
      <h2 className="mb-2.5 text-[12px] font-bold uppercase tracking-wider text-slate-500">Assinatura do cliente</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo rotulo="Nome de quem assina *"><Input value={p.nome} onChange={e => setP(x => ({ ...x, nome: e.target.value }))} /></Campo>
        <Campo rotulo="Cargo"><Input value={p.cargo} onChange={e => setP(x => ({ ...x, cargo: e.target.value }))} /></Campo>
        <Campo rotulo="Documento"><Input value={p.documento} onChange={e => setP(x => ({ ...x, documento: e.target.value }))} placeholder="RG ou CPF" /></Campo>
      </div>
      <div className="mt-3"><AssinaturaPad onChange={(png, em) => setAss({ png, em })} /></div>
      <div className="mt-2 flex justify-end gap-2">
        <Botao onClick={onCancelar}>Cancelar</Botao>
        <Botao variante="sucesso" disabled={!p.nome.trim() || !ass.png || enviando}
          onClick={async () => { setEnviando(true); await onAssinar({ ...p, assinatura: ass.png!, em: ass.em! }); setEnviando(false) }}>
          <CheckCircle2 size={14} />Registrar assinatura
        </Botao>
      </div>
    </section>
  )
}
