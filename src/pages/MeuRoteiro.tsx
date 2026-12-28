// Meu roteiro — a tela do técnico em campo.
//
// É a única tela pensada para ser usada de pé, com uma mão, no sol: alvos grandes,
// uma parada por vez, e só dois botões por item ("Concluí" e "Não deu"). Tudo que o
// técnico marca aqui é o que o PCM lê no painel, sem ninguém ligar para ninguém.
//
// Dedo em tela de celular erra, e as duas marcações são definitivas de lados opostos:
// "Concluí" arquiva o item, "Não deu" tira ele do dia. Então tudo aqui desfaz. A barra do
// rodapé reverte a última marcação (inclusive o reagendamento, que sumiu da tela), e o item
// concluído guarda o próprio "Desfazer" — porque o engano às vezes só aparece na parada
// seguinte. Desfazer devolve exatamente o estado anterior, não um status adivinhado.
//
// O que o técnico NÃO faz aqui: fechar o roteiro do dia (é do PCM/expedição, e a RLS
// nem deixaria gravar o fechamento) e mexer em roteiro de outra pessoa.
import { Check, ChevronDown, Clock, FileSignature, MapPin, Navigation, Play, Plus, Printer, CheckCircle2, CircleDashed, Undo2, Wrench, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { listarRascunhos, type Rascunho } from '../lib/documentos'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useData } from '../hooks/useData'
import { useToast } from '../hooks/useToast'
import { useEncerradas } from '../hooks/useEncerradas'
import { ModalPendente } from '../components/ModalPendente'
import { ModalFeitoNoLocal } from '../components/FeitoNoLocal'
import { ModalItensGastos } from '../components/ItensGastos'
import { listarGastos, type GastoLancado } from '../lib/gastos'
import { listarFeitos, type FeitoNoLocal } from '../lib/feito-no-local'
import { LinhaDoAndamento, useAgora, useIniciosDoDia } from '../components/AndamentoNop'
import { useParametrosNop } from '../components/PainelNop'
import { andamentoDoTecnico, noRelogio, type Andamento } from '../lib/nop-andamento'
import { chaveDoInicio } from '../lib/nop-inicio'
import { EspelhoRoteiro } from '../components/EspelhoRoteiro'
import { usePrint } from '../components/Print'
import { BadgeTipo, Select, Vazio, cx } from '../components/ui'
import { STATUS_EM_ROTA } from '../lib/status'
import { addDias, agrupar, chaveParada, fmtData, fmtPatrimonio, hojeISO, horaDe, ordenarParadas } from '../lib/format'
import type { Demanda, Tecnico } from '../lib/types'

export function MeuRoteiro() {
  const { demandas, tecnicos, equipamentos, acoes, tecnicoPorId } = useData()
  const { usuario, pode } = useAuth()
  const { toast, erro } = useToast()
  const { imprimir } = usePrint()

  const meuTec = usuario?.perfil.papel === 'TECNICO' ? usuario.perfil.tecnico_id : null
  // Quem não é técnico (PCM conferindo, ADMIN) escolhe de quem é o roteiro.
  const [escolhido, setEscolhido] = useState<string>(() => localStorage.getItem('meu-roteiro-tec') ?? '')
  const tecnicoId = (meuTec ?? escolhido) || null
  const tecnico = tecnicoPorId(tecnicoId)

  const [data, setData] = useState(hojeISO())
  const [pendente, setPendente] = useState<Demanda[] | null>(null)
  // Última marcação, com as demandas COMO ESTAVAM antes dela — é o que o desfazer regrava.
  const [ultima, setUltima] = useState<{ rotulo: string; antes: Demanda[] } | null>(null)
  const executar = pode('roteiro.executar')

  const encerradas = useEncerradas(useMemo(() => [data], [data]), tecnicoId)

  // O feito no local (0035): o que entrou pelo "+ Fiz a mais aqui", e a parada aberta nele.
  const [feitos, setFeitos] = useState<FeitoNoLocal[]>([])
  const [fizAMais, setFizAMais] = useState<Demanda[] | null>(null)
  const [recarregarFeitos, setRecarregarFeitos] = useState(0)
  useEffect(() => {
    let vivo = true
    if (tecnicoId) listarFeitos({ datas: [data], tecnicoId }).then(f => { if (vivo) setFeitos(f) }).catch(() => null)
    return () => { vivo = false }
  }, [tecnicoId, data, recarregarFeitos])
  const noLocal = useMemo(() => new Set(feitos.map(f => f.demanda_id)), [feitos])
  const escritorio = usuario?.perfil.papel === 'ADMIN' || usuario?.perfil.papel === 'PCM'

  // O documento já pronto (rascunho de chamado, 0031): o card abre nele, e não num em branco.
  const [rascunhos, setRascunhos] = useState<Rascunho[]>([])
  useEffect(() => { let vivo = true; listarRascunhos().then(r => { if (vivo) setRascunhos(r) }); return () => { vivo = false } }, [tecnicoId, data])
  const rascunhoDa = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of rascunhos) for (const id of [r.demanda_id, ...(r.demanda_ids ?? [])]) if (id) m.set(id, r.id)
    return m
  }, [rascunhos])
  const abertas = useMemo(
    () => demandas.filter(d => STATUS_EM_ROTA.includes(d.status) && d.tecnico_id === tecnicoId && d.data_planejada === data),
    [demandas, tecnicoId, data])

  // As encerradas continuam na lista, riscadas: é o que prova o progresso do dia.
  const todas = useMemo(() => [...abertas, ...encerradas].sort(ordenarParadas), [abertas, encerradas])
  const paradas = useMemo(() => Array.from(agrupar(todas, chaveParada).values()), [todas])

  // Os itens gastos nas manutenções do dia. `null` = o banco ainda não tem a 0136 do
  // Estoque, e o botão não aparece.
  const manutencoes = useMemo(() => todas.filter(d => d.tipo === 'MANUTENÇÃO').map(d => d.id).sort().join(','), [todas])
  const [gastos, setGastos] = useState<GastoLancado[] | null>(null)
  const [gastosDe, setGastosDe] = useState<Demanda | null>(null)
  const [recarregarGastos, setRecarregarGastos] = useState(0)
  useEffect(() => {
    let vivo = true
    if (manutencoes) listarGastos(manutencoes.split(',')).then(g => { if (vivo) setGastos(g) }).catch(e => { if (vivo) { setGastos([]); erro(e) } })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manutencoes, recarregarGastos])
  const feitas = todas.filter(d => d.status === 'FINALIZADO').length
  const feitasNoLocal = todas.filter(d => noLocal.has(d.id) || d.origem === 'NO_LOCAL').length
  const veiculo = todas.find(d => d.veiculo)?.veiculo

  // NOP ao vivo (fase 2): como o dia dele está indo, e quando volta. Só hoje.
  const nop = useParametrosNop()
  const agora = useAgora()
  const ehHoje = data === hojeISO()
  const inicios = useIniciosDoDia(ehHoje ? data : null, todas.filter(d => d.status === 'EM_DESLOCAMENTO').length)
  const andamento: Andamento | null = useMemo(() => {
    if (data !== hojeISO() || !tecnicoId || !todas.length) return null
    const naoDeu = demandas.filter(d => d.reagendado_de_tecnico_id === tecnicoId && d.reagendado_de_data === data).length
    return andamentoDoTecnico(tecnico ?? { id: tecnicoId, nome: 'Técnico' }, data, todas, nop.parametros, noRelogio(agora), {
      noLocal, naoDeu, saiuAs: inicios.get(chaveDoInicio(tecnicoId, data)) ?? null,
    })
  }, [data, tecnicoId, tecnico, todas, demandas, nop.parametros, agora, noLocal, inicios])
  const naRua = abertas.some(d => d.status === 'EM_DESLOCAMENTO')

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn()
      if (msg) toast(msg)
      // Concluído o último item do dia, o roteiro fecha e vai para o arquivo sozinho.
      if (tecnicoId && tecnico && todas.length) {
        const arq = await acoes.arquivarSeCompleto({
          tecnicoId, tecnicoNome: tecnico.nome, data,
          ids: todas.map(d => d.id), veiculo: veiculo ?? null,
          usuarioId: usuario?.id ?? null,
        }).catch(() => null)
        if (arq) toast('Roteiro do dia concluído e arquivado.', 'info')
      }
    } catch (e) { erro(e) }
  }
  const escolher = (id: string) => { setEscolhido(id); localStorage.setItem('meu-roteiro-tec', id) }

  /** Para onde volta um item concluído por engano: se o dia já começou, ele volta para a rua. */
  const statusEmRota = () => (todas.some(d => d.status === 'EM_DESLOCAMENTO') ? 'EM_DESLOCAMENTO' : 'AGUARDANDO_SAIDA') as Demanda['status']
  const desfazer = (antes: Demanda[]) => run(async () => { await acoes.desfazerMarcacao(antes); setUltima(null) }, 'Desfeito.')
  const marcou = (rotulo: string, antes: Demanda[]) => setUltima({ rotulo, antes })

  if (!tecnicoId) {
    return (
      <div className="mx-auto max-w-lg px-4 py-8">
        <Vazio titulo="De quem é o roteiro?" texto="Esta tela mostra um roteiro por vez. O técnico entra direto no seu; quem é do PCM escolhe abaixo.">
          <Select value={escolhido} onChange={e => escolher(e.target.value)} className="w-64">
            <option value="">Selecione o técnico…</option>
            {tecnicos.filter(t => t.ativo).map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </Select>
        </Vazio>
        {usuario?.perfil.papel === 'TECNICO' && (
          <p className="mt-4 rounded-lg bg-amber-50 px-4 py-3 text-[13px] text-amber-900 ring-1 ring-amber-200">
            Seu usuário é do tipo técnico mas não está vinculado a nenhum cadastro em <b>Técnicos</b>. Peça ao PCM para
            fazer o vínculo — sem ele o app não sabe quais paradas são suas.
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl px-3 pb-24 pt-3 sm:px-4">
      <Cabecalho
        tecnico={tecnico} veiculo={veiculo ?? undefined} data={data} onData={setData}
        feitas={feitas} total={todas.length} naRua={naRua} noLocal={feitasNoLocal} andamento={andamento}
        podeTrocar={!meuTec} tecnicos={tecnicos} tecnicoId={tecnicoId} onTecnico={escolher}
        onImprimir={todas.length ? () => imprimir(<EspelhoRoteiro tecnico={tecnico} data={data} itens={todas} />) : undefined}
        onIniciar={executar && abertas.some(d => d.status !== 'EM_DESLOCAMENTO') ? () => run(() => acoes.iniciarRota(abertas), 'Boa rota!') : undefined}
      />

      {todas.length === 0 && (
        <Vazio titulo={`Nada para ${fmtData(data)}`} texto="Quando o PCM gerar o roteiro desta data, as paradas aparecem aqui — e o app avisa sozinho, sem precisar recarregar." />
      )}

      <div className="mt-3 space-y-2.5">
        {paradas.map((its, i) => (
          <Parada key={its[0].id} itens={its} numero={i + 1}
            executar={executar} rascunhoDa={rascunhoDa} noLocal={noLocal}
            gastos={gastos} onGastos={executar ? setGastosDe : undefined}
            onFizAMais={executar ? () => setFizAMais(its) : undefined}
            onFinalizar={lista => {
              // Sem toast: a barra do rodapé já diz o que aconteceu, e o aviso cairia
              // exatamente em cima do botão "Desfazer" nos primeiros segundos — que é
              // justamente quando quem tocou errado vai procurá-lo.
              marcou(lista.length > 1 ? `Parada ${i + 1} concluída · ${lista.length} itens` : `"${lista[0].equipamento_nome ?? 'Item'}" concluído`, lista)
              run(() => acoes.finalizar(lista.map(d => d.id)), '')
            }}
            onPendente={lista => setPendente(lista)}
            onDesfazer={executar ? d => desfazer([{ ...d, status: statusEmRota(), finalizado_em: null }]) : undefined} />
        ))}
      </div>

      {gastosDe && (
        <ModalItensGastos demanda={gastosDe} lancados={(gastos ?? []).filter(g => g.demanda_id === gastosDe.id)}
          onFechar={() => setGastosDe(null)} onMudou={() => setRecarregarGastos(n => n + 1)} />
      )}

      {fizAMais && tecnicoId && (
        <ModalFeitoNoLocal parada={fizAMais} tecnicoId={tecnicoId} data={data} demandas={demandas} equipamentos={equipamentos} tecnicos={tecnicos}
          escritorio={escritorio} usuarioNome={usuario?.perfil.nome ?? null}
          onFechar={() => setFizAMais(null)}
          onLancado={() => { setFizAMais(null); setRecarregarFeitos(n => n + 1); run(async () => {}, '') }} />
      )}

      {/* Reagendar tira o item do dia — pode ter sido o último em rota, então revalida o arquivo. */}
      {pendente && <ModalPendente itens={pendente} titulo="Não deu para fazer"
        onSalvo={anteriores => marcou(anteriores.length > 1 ? `${anteriores.length} itens reagendados` : `"${anteriores[0].equipamento_nome ?? 'Item'}" reagendado`, anteriores)}
        onFechar={() => { setPendente(null); run(async () => {}, '') }} />}

      {/* O reagendado some da tela; sem esta barra não haveria por onde trazê-lo de volta. */}
      {executar && ultima && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-700 bg-slate-800 px-3 py-2.5 pb-[calc(0.625rem+var(--safe-bottom))] text-white shadow-lg print:hidden">
          <div className="mx-auto flex max-w-3xl items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-white/80">{ultima.rotulo}</span>
            <button onClick={() => desfazer(ultima.antes)}
              className="toque flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-[13px] font-bold text-slate-900 hover:bg-slate-100">
              <Undo2 size={15} />Desfazer
            </button>
            <button onClick={() => setUltima(null)} title="Fechar" className="toque flex w-8 shrink-0 items-center justify-center rounded-lg text-white/60 hover:bg-white/10"><X size={16} /></button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- cabeçalho fixo do dia
function Cabecalho({ tecnico, veiculo, data, onData, feitas, total, naRua, noLocal, andamento, podeTrocar, tecnicos, tecnicoId, onTecnico, onImprimir, onIniciar }: {
  tecnico: Tecnico | undefined; veiculo: string | undefined; data: string; onData(v: string): void
  feitas: number; total: number; naRua: boolean
  /** Quantas das concluídas entraram pelo "+ Fiz a mais aqui". */
  noLocal: number
  /** O NOP ao vivo, só hoje. */
  andamento: Andamento | null
  podeTrocar: boolean; tecnicos: Tecnico[]; tecnicoId: string; onTecnico(id: string): void
  onImprimir?(): void; onIniciar?(): void
}) {
  const pct = total ? Math.round((feitas / total) * 100) : 0
  const hoje = hojeISO()
  const atalhos: [string, string][] = [['Ontem', addDias(hoje, -1)], ['Hoje', hoje], ['Amanhã', addDias(hoje, 1)]]

  return (
    <section className="overflow-hidden rounded-2xl bg-gradient-to-br from-brand-800 to-brand-600 text-white shadow-sm">
      <div className="px-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-acento-400">Roteiro do dia</div>
            <h1 className="mt-0.5 truncate text-[22px] font-extrabold leading-tight">{tecnico?.nome ?? 'Sem técnico'}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-white/80">
              <span>🚗 {veiculo ?? 'veículo não informado'}</span>
              <span>📅 {fmtData(data)}</span>
              {naRua && <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-[11px] font-bold text-emerald-200 ring-1 ring-emerald-400/30">Em rota</span>}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-[26px] font-black leading-none tabular-nums">{feitas}<span className="text-[15px] font-bold text-white/60">/{total}</span></div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white/60">concluídas</div>
            {noLocal > 0 && <div className="mt-0.5 text-[10.5px] font-bold text-acento-400">{noLocal} feita{noLocal === 1 ? '' : 's'} no local</div>}
          </div>
        </div>

        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/15">
          <div className="h-full rounded-full bg-acento-500 transition-[width] duration-500" style={{ width: `${pct}%` }} />
        </div>
        {andamento && <div className="mt-2"><LinhaDoAndamento a={andamento} /></div>}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 bg-black/15 px-3 py-2.5">
        {atalhos.map(([rotulo, iso]) => (
          <button key={iso} onClick={() => onData(iso)}
            className={cx('toque rounded-lg px-3 py-1.5 text-[12.5px] font-bold transition',
              data === iso ? 'bg-white text-brand-800' : 'bg-white/10 text-white/85 hover:bg-white/20')}>
            {rotulo}
          </button>
        ))}
        <input type="date" value={data} onChange={e => onData(e.target.value)}
          className="toque rounded-lg bg-white/10 px-2 py-1.5 text-[12.5px] font-medium text-white [color-scheme:dark]" />

        <div className="flex-1" />

        {podeTrocar && (
          <select value={tecnicoId} onChange={e => onTecnico(e.target.value)}
            className="toque max-w-[9.5rem] rounded-lg bg-white/10 px-2 py-1.5 text-[12.5px] font-medium text-white [color-scheme:dark]">
            {tecnicos.filter(t => t.ativo || t.id === tecnicoId).map(t => <option key={t.id} value={t.id} className="text-slate-800">{t.nome}</option>)}
          </select>
        )}
        {onImprimir && <button onClick={onImprimir} title="Imprimir o espelho" className="toque rounded-lg bg-white/10 px-2.5 py-1.5 text-white hover:bg-white/20"><Printer size={15} /></button>}
        {onIniciar && <button onClick={onIniciar} className="toque flex items-center gap-1.5 rounded-lg bg-acento-500 px-3 py-1.5 text-[12.5px] font-bold text-brand-900 hover:bg-acento-400"><Play size={14} />Iniciar rota</button>}
      </div>
      {onIniciar && data === hojeISO() && (
        <p className="bg-black/25 px-3 py-1.5 text-[11.5px] text-white/80">Toque <b className="text-acento-400">Iniciar rota</b> quando sair da base: o NOP conta o seu dia a partir daí.</p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- uma parada (cliente + local)
function Parada({ itens, numero, executar, rascunhoDa, noLocal, gastos, onGastos, onFizAMais, onFinalizar, onPendente, onDesfazer }: {
  itens: Demanda[]; numero: number; executar: boolean
  /** Demandas que entraram pelo "+ Fiz a mais aqui" (0035). */
  noLocal: Set<string>
  /** O que se lançou de itens gastos; nulo esconde o botão. */
  gastos: GastoLancado[] | null
  onGastos?(d: Demanda): void
  onFizAMais?(): void
  /** demanda → rascunho do chamado que a abriu (o documento já preenchido). */
  rascunhoDa: Map<string, string>
  onFinalizar(lista: Demanda[]): void; onPendente(lista: Demanda[]): void
  onDesfazer?(d: Demanda): void
}) {
  const p0 = itens[0]
  const nav = useNavigate()
  const abertos = itens.filter(d => STATUS_EM_ROTA.includes(d.status))
  const concluida = abertos.length === 0
  // Parada resolvida começa recolhida: o que importa é o que ainda falta.
  const [aberta, setAberta] = useState(!concluida)

  const mapa = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p0.local, p0.cliente_nome].filter(Boolean).join(', '))}`

  return (
    <section className={cx('overflow-hidden rounded-xl bg-white shadow-sm ring-1 transition', concluida ? 'ring-emerald-200' : 'ring-slate-200')}>
      <header className={cx('flex items-center gap-3 px-3 py-3', concluida && 'bg-emerald-50/70')}>
        <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[14px] font-black text-white',
          concluida ? 'bg-emerald-500' : 'bg-acao-500')}>
          {concluida ? <Check size={18} /> : numero}
        </span>
        <button onClick={() => setAberta(a => !a)} className="min-w-0 flex-1 text-left">
          <div className={cx('truncate text-[15px] font-bold', concluida ? 'text-emerald-900' : 'text-slate-900')}>{p0.cliente_nome ?? '—'}</div>
          <div className="truncate text-[12.5px] text-slate-500"><MapPin size={11} className="mr-0.5 inline text-red-500" />{p0.local ?? '—'}</div>
        </button>
        <a href={mapa} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()}
          title="Abrir no mapa" className="toque flex w-10 items-center justify-center rounded-lg text-brand-600 hover:bg-brand-50">
          <Navigation size={18} />
        </a>
        <button onClick={() => setAberta(a => !a)} className="toque flex w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100">
          <ChevronDown size={18} className={cx('transition', !aberta && '-rotate-90')} />
        </button>
      </header>

      {aberta && (
        <div className="divide-y divide-slate-100 border-t border-slate-100">
          {itens.map(d => <Item key={d.id} d={d} noLocal={noLocal.has(d.id) || d.origem === 'NO_LOCAL'} executar={executar} onFinalizar={() => onFinalizar([d])} onPendente={() => onPendente([d])} onDesfazer={onDesfazer}
            documentoPronto={rascunhoDa.has(d.id)}
            gastos={gastos?.filter(g => g.demanda_id === d.id)}
            onGastos={onGastos && gastos && d.tipo === 'MANUTENÇÃO' ? () => onGastos(d) : undefined}
            onDocumento={() => rascunhoDa.has(d.id)
              ? nav(`/documentos?rascunho=${rascunhoDa.get(d.id)}`)
              : nav('/documentos?novo=1', { state: { cards: [d] } })} />)}

          {/* O comprovante quando o Sisloc está fora (0023): nasce do card, com a assinatura do cliente. */}
          {itens.length > 1 && (
            <div className="px-3 pt-3">
              <button onClick={() => {
                const pronto = itens.map(d => rascunhoDa.get(d.id)).find(Boolean)
                if (pronto) nav(`/documentos?rascunho=${pronto}`)
                else nav('/documentos?novo=1', { state: { cards: itens.filter(d => d.status !== 'CANCELADO') } })
              }}
                className="toque flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-[13.5px] font-bold text-brand-700 ring-1 ring-brand-200 transition hover:bg-brand-50">
                <FileSignature size={16} />Documento da parada ({itens.length} itens)
              </button>
            </div>
          )}

          {onFizAMais && (
            <div className="px-3 pt-3">
              <button onClick={onFizAMais}
                className="toque flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-[13.5px] font-bold text-slate-700 ring-1 ring-dashed ring-slate-300 transition hover:bg-slate-50">
                <Plus size={16} />Fiz a mais aqui
              </button>
            </div>
          )}

          {executar && abertos.length > 1 && (
            <div className="p-3">
              <button onClick={() => onFinalizar(abertos)}
                className="toque flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-[14px] font-bold text-white shadow-sm transition hover:bg-emerald-700">
                <CheckCircle2 size={17} />Concluir a parada inteira ({abertos.length} itens)
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- um item dentro da parada
function Item({ d, noLocal, executar, onFinalizar, onPendente, onDesfazer, onDocumento, documentoPronto, gastos = [], onGastos }: {
  d: Demanda; noLocal?: boolean; executar: boolean; onFinalizar(): void; onPendente(): void
  onDesfazer?(d: Demanda): void
  onDocumento(): void
  documentoPronto?: boolean
  gastos?: GastoLancado[]
  onGastos?(): void
}) {
  const feito = d.status === 'FINALIZADO'
  const cancelado = d.status === 'CANCELADO'
  const encerrado = feito || cancelado

  return (
    <div className={cx('px-3 py-3', feito && 'bg-emerald-50/40', cancelado && 'bg-slate-50')}>
      <div className="flex items-start gap-2.5">
        {encerrado
          ? <CheckCircle2 size={17} className={cx('mt-0.5 shrink-0', feito ? 'text-emerald-600' : 'text-slate-400')} />
          : <CircleDashed size={17} className="mt-0.5 shrink-0 text-slate-300" />}
        <div className="min-w-0 flex-1">
          <div className={cx('text-[14px] font-semibold leading-snug', encerrado ? 'text-slate-400 line-through' : 'text-slate-800')}>{d.equipamento_nome ?? '—'}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
            <BadgeTipo tipo={d.tipo} />
            {noLocal && <span className="rounded-full bg-violet-50 px-1.5 py-0.5 text-[10.5px] font-bold text-violet-800 ring-1 ring-violet-200">feito no local</span>}
            <span className={d.patrimonio ? 'font-mono font-semibold text-slate-700' : ''}>{fmtPatrimonio(d)}</span>
            <span className="om">OS {d.om ?? '—'}</span>
            {d.status_separacao !== 'SEPARADO' && !encerrado && <span className="font-semibold text-amber-700">material não separado</span>}
            {!cancelado && (
              <button onClick={onDocumento} title="Comprovante com a assinatura do cliente (quando o Sisloc está fora)"
                className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-bold text-brand-700 ring-1 ring-brand-200 hover:bg-brand-50">
                <FileSignature size={13} />{documentoPronto ? 'Documento pronto' : 'Documento'}
              </button>
            )}
          </div>
          {d.observacao && <p className="mt-1.5 rounded-md bg-amber-50 px-2 py-1 text-[12px] text-amber-900">⚠ {d.observacao}</p>}
        </div>
      </div>

      {onGastos && !cancelado && (
        <button onClick={onGastos}
          className="toque mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-white py-2.5 text-[13.5px] font-bold text-brand-700 ring-1 ring-brand-200 transition hover:bg-brand-50">
          <Wrench size={15} />{gastos.length ? `Itens gastos (${gastos.length})` : 'Itens gastos'}
          {gastos.some(g => g.situacao === 'recusado') && <span className="text-red-700">· item recusado</span>}
        </button>
      )}

      {executar && !encerrado && (
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button onClick={onFinalizar}
            className="toque flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-[13.5px] font-bold text-white shadow-sm transition hover:bg-emerald-700">
            <Check size={16} />Concluí
          </button>
          <button onClick={onPendente}
            className="toque flex items-center justify-center gap-1.5 rounded-xl bg-white py-2.5 text-[13.5px] font-bold text-amber-800 ring-1 ring-amber-300 transition hover:bg-amber-50">
            <Clock size={16} />Não deu
          </button>
        </div>
      )}
      {feito && (
        <div className="mt-1.5 flex items-center gap-2 pl-7">
          <span className="text-[11.5px] font-semibold text-emerald-700">Concluído{d.finalizado_em ? ` às ${horaDe(d.finalizado_em)}` : ''}</span>
          {onDesfazer && (
            <button onClick={() => onDesfazer(d)} title="Reabrir este item"
              className="toque inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-bold text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-slate-700">
              <Undo2 size={12} />Desfazer
            </button>
          )}
        </div>
      )}
      {cancelado && <div className="mt-1.5 pl-7 text-[11.5px] font-semibold text-slate-500">Cancelado pelo PCM</div>}
    </div>
  )
}
