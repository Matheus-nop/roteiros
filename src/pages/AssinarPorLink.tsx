// A página do link de assinatura (0023): o cliente abre no celular dele, SEM
// login, confere o documento e assina com o dedo. Só vê o documento do link, e
// assina uma vez — quem garante é o banco (`documento_pelo_link` e
// `assinar_documento_pelo_link`, security definer); o anon não lê tabela.
import { CheckCircle2, Printer } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { AssinaturaPad } from '../components/AssinaturaPad'
import { BotoesPdf } from '../components/BotoesPdf'
import { FolhaContrato } from '../components/FolhaContrato'
import { FolhaDocumento, FolhaNaTela } from '../components/FolhaDocumento'
import { gerarContrato, imprimirPdf } from '../lib/contrato-navegador'
import { Logo } from '../components/Logo'
import { usePrint } from '../components/Print'
import { Botao, Campo, Carregando, Input } from '../components/ui'
import { MODELOS, assinarPeloLink, dataHora, documentoPeloLink, nomeDoArquivo, numeroDoc, type DocumentoPeloLink } from '../lib/documentos'

export function AssinarPorLink({ token }: { token: string }) {
  const { imprimir } = usePrint()
  const [doc, setDoc] = useState<DocumentoPeloLink | null | undefined>(undefined)
  const [falha, setFalha] = useState<string | null>(null)
  const [p, setP] = useState({ nome: '', cargo: '', documento: '' })
  const [ass, setAss] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [concordo, setConcordo] = useState(false)

  const carregar = useCallback(async () => {
    try { setDoc(await documentoPeloLink(token)) } catch (e) { setFalha(e instanceof Error ? e.message : String(e)); setDoc(null) }
  }, [token])
  useEffect(() => { carregar() }, [carregar])

  if (doc === undefined) return <Carregando texto="Abrindo o documento…" />

  const vencido = doc && !doc.cliente_assinou_em && new Date(doc.vence_em) < new Date()
  const folha = doc && (
    <FolhaDocumento tipo={doc.tipo} numero={doc.numero} revisao={doc.revisao} dados={doc.dados} emitidoEm={doc.criado_em}
      correcao={doc.correcao_motivo ? { motivo: doc.correcao_motivo, por: doc.correcao_por ?? null, em: doc.correcao_em ?? null, tipoAnterior: doc.correcao_tipo_anterior ?? null } : null}
      nosso={{ nome: doc.nosso_nome, cargo: doc.nosso_cargo, documento: doc.nosso_documento, assinatura: doc.nossa_assinatura, em: doc.nosso_assinou_em }}
      cliente={{ nome: doc.cliente_nome, cargo: doc.cliente_cargo, documento: doc.cliente_documento, assinatura: doc.cliente_assinatura, em: doc.cliente_assinou_em }} />
  )

  // 0032: o contrato em PDF — o cliente vê a assinatura dele já no lugar, antes de mandar.
  const ehContrato = doc?.tipo === 'CONTRATO' && !!doc.pdf
  const assinado = !!doc?.cliente_assinou_em
  const pedidoDoContrato = doc && ehContrato ? {
    base64: doc.pdf!, sha256: doc.pdf_sha256 ?? null, numeroApp: numeroDoc(doc.numero, doc.revisao), emitidoEm: doc.criado_em,
    nosso: { nome: doc.nosso_nome, cargo: doc.nosso_cargo, documento: doc.nosso_documento, assinatura: doc.nossa_assinatura, em: doc.nosso_assinou_em },
    cliente: assinado
      ? { nome: doc.cliente_nome, cargo: doc.cliente_cargo, documento: doc.cliente_documento, assinatura: doc.cliente_assinatura, em: doc.cliente_assinou_em, via: doc.cliente_via ?? 'link' }
      : { nome: p.nome || null, cargo: p.cargo || null, documento: p.documento || null, assinatura: ass, em: ass ? new Date().toISOString() : null, via: 'link' },
  } : null

  return (
    <div className="min-h-screen bg-[#f5f7fa]">
      <header className="flex items-center gap-3 bg-gradient-to-r from-brand-800 to-brand-600 px-4 py-3 text-white print:hidden">
        <Logo claro altura={26} />
        <span className="text-[13px] font-semibold text-white/85">Assinatura de documento</span>
      </header>

      <main className="mx-auto max-w-3xl px-3 pb-16 pt-4">
        {!doc ? (
          <div className="rounded-xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200">
            <p className="text-[15px] font-bold text-slate-800">Link inválido</p>
            <p className="mt-1 text-[13px] text-slate-500">{falha ?? 'Este link não abre nenhum documento. Confira com quem mandou.'}</p>
          </div>
        ) : (
          <>
            <h1 className="text-lg font-bold text-slate-900">{MODELOS[doc.tipo].titulo.toLowerCase().replace(/^./, c => c.toUpperCase())}</h1>
            <p className="text-[13px] text-slate-500">{numeroDoc(doc.numero, doc.revisao)} · Nova Opção · emitido em {dataHora(doc.criado_em)} por {doc.nosso_nome}</p>

            <div className="mt-3">{pedidoDoContrato ? <FolhaContrato {...pedidoDoContrato} /> : <FolhaNaTela>{folha}</FolhaNaTela>}</div>

            {doc.cliente_assinou_em ? (
              <div className="mt-4 rounded-xl bg-emerald-50 p-4 text-center ring-1 ring-emerald-200">
                <CheckCircle2 className="mx-auto text-emerald-600" size={28} />
                <p className="mt-1 text-[15px] font-bold text-emerald-900">Documento assinado</p>
                <p className="text-[13px] text-emerald-800">por {doc.cliente_nome} em {dataHora(doc.cliente_assinou_em)}. Obrigado!</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {pedidoDoContrato ? (
                    <>
                      <BotoesPdf gerar={() => gerarContrato(pedidoDoContrato)} nome={nomeDoArquivo(doc)} chave={doc.cliente_assinou_em} />
                      <Botao onClick={() => { gerarContrato(pedidoDoContrato).then(imprimirPdf).catch(() => null) }}><Printer size={14} />Imprimir</Botao>
                    </>
                  ) : (
                    <>
                      {folha && <BotoesPdf folha={folha} nome={nomeDoArquivo(doc)} chave={doc.cliente_assinou_em} />}
                      <Botao onClick={() => folha && imprimir(folha)}><Printer size={14} />Imprimir</Botao>
                    </>
                  )}
                </div>
              </div>
            ) : doc.excluido ? (
              <div className="mt-4 rounded-xl bg-amber-50 p-4 text-center text-[13px] text-amber-900 ring-1 ring-amber-200">
                Este documento foi excluído pela Nova Opção e não vale mais. Se precisar, peça um documento novo.
              </div>
            ) : doc.substituido ? (
              <div className="mt-4 rounded-xl bg-amber-50 p-4 text-center text-[13px] text-amber-900 ring-1 ring-amber-200">
                Este documento foi alterado pela Nova Opção e não vale mais. Peça o link da versão nova.
              </div>
            ) : vencido ? (
              <div className="mt-4 rounded-xl bg-amber-50 p-4 text-center text-[13px] text-amber-900 ring-1 ring-amber-200">
                Este link venceu. Peça à Nova Opção um documento novo.
              </div>
            ) : (
              <section className="mt-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <h2 className="text-[14px] font-bold text-slate-800">Sua assinatura</h2>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <Campo rotulo="Nome completo *"><Input value={p.nome} onChange={e => setP(x => ({ ...x, nome: e.target.value }))} autoComplete="name" /></Campo>
                  <Campo rotulo="Cargo"><Input value={p.cargo} onChange={e => setP(x => ({ ...x, cargo: e.target.value }))} /></Campo>
                  <Campo rotulo={ehContrato ? 'CPF * (vai no contrato)' : 'Documento (RG ou CPF)'}><Input value={p.documento} onChange={e => setP(x => ({ ...x, documento: e.target.value }))} inputMode="numeric" /></Campo>
                </div>
                <div className="mt-3"><AssinaturaPad onChange={png => setAss(png)} /></div>
                <label className="mt-2 flex items-start gap-2 text-[12.5px] text-slate-600">
                  <input type="checkbox" checked={concordo} onChange={e => setConcordo(e.target.checked)} className="mt-0.5" />
                  {ehContrato ? 'Li o contrato acima e concordo com todas as cláusulas.' : 'Li o documento acima e concordo com o que ele declara.'}
                </label>
                {falha && <p className="mt-2 text-[12.5px] font-semibold text-red-700">{falha}</p>}
                <Botao variante="sucesso" className="mt-3 w-full justify-center py-2.5" disabled={!p.nome.trim() || (ehContrato && !p.documento.trim()) || !ass || !concordo || enviando}
                  onClick={async () => {
                    setEnviando(true); setFalha(null)
                    try { await assinarPeloLink(token, { ...p, assinatura: ass! }); await carregar() }
                    catch (e) { setFalha(e instanceof Error ? e.message : String(e)) }
                    finally { setEnviando(false) }
                  }}>
                  <CheckCircle2 size={15} />{enviando ? 'Enviando…' : ehContrato ? 'Assinar o contrato' : 'Assinar o documento'}
                </Botao>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}
