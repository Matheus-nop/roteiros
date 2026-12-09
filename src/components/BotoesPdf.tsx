// Gerar o PDF no aparelho e mandá-lo: dois passos, porque compartilhar pede um
// toque "fresco" e gerar leva um segundo (ver `lib/pdf.tsx`).
import { Download, FileDown, Loader2, Share2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { abrirPdf, compartilharPdf, gerarPdf, podeCompartilharArquivo } from '../lib/pdf'
import { cx } from './ui'

const BOTAO = 'toque inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold shadow-sm ring-1 ring-inset transition disabled:opacity-60'

export function BotoesPdf({ folha, gerar: gerarPronto, nome, texto, chave }: {
  folha?: ReactNode
  /** O PDF já feito por outro caminho (o contrato, 0032): então a folha não se fotografa. */
  gerar?: () => Promise<Blob>
  nome: string
  /** O texto que vai junto no compartilhar (WhatsApp). */
  texto?: string
  /** Muda quando a folha muda (o cliente assinou): o PDF velho não vale mais. */
  chave: string
}) {
  const [pdf, setPdf] = useState<Blob | null>(null)
  const [gerando, setGerando] = useState(false)
  const [falha, setFalha] = useState<string | null>(null)
  useEffect(() => { setPdf(null) }, [chave])
  const compartilha = podeCompartilharArquivo(nome)

  const gerar = async () => {
    setGerando(true); setFalha(null)
    try { setPdf(gerarPronto ? await gerarPronto() : await gerarPdf(folha)) }
    catch (e) { setFalha(e instanceof Error ? e.message : String(e)) }
    finally { setGerando(false) }
  }

  if (!pdf) {
    return (
      <span className="inline-flex flex-col">
        <button type="button" onClick={gerar} disabled={gerando} className={cx(BOTAO, 'bg-[#1a56db] text-white ring-[#1a56db] hover:bg-[#1748c9]')}>
          {gerando ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />}{gerando ? 'Gerando o PDF…' : 'Gerar PDF'}
        </button>
        {falha && <span className="mt-1 text-[11.5px] font-semibold text-red-700">Não deu para gerar: {falha}</span>}
      </span>
    )
  }
  return (
    <>
      {compartilha && (
        <button type="button" className={cx(BOTAO, 'bg-[#1a56db] text-white ring-[#1a56db] hover:bg-[#1748c9]')}
          onClick={() => compartilharPdf(pdf, nome, texto).catch(e => { if (e?.name !== 'AbortError') abrirPdf(pdf, nome) })}>
          <Share2 size={15} />Compartilhar PDF
        </button>
      )}
      <button type="button" onClick={() => abrirPdf(pdf, nome)} className={cx(BOTAO, compartilha ? 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50' : 'bg-[#1a56db] text-white ring-[#1a56db]')}>
        <Download size={15} />{compartilha ? 'Abrir PDF' : 'Baixar PDF'}
      </button>
    </>
  )
}
