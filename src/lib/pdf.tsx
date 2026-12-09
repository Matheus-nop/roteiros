// O PDF do documento de campo, feito NO APARELHO.
//
// O `window.print()` não faz nada no iPhone com o app aberto pelo ícone, e no
// Android pede três toques até achar "Salvar como PDF". Aqui a folha é
// desenhada fora da tela, fotografada (`html2canvas-pro`, que entende as
// cores `oklch` do Tailwind 4) e posta num A4 (`jspdf`). As duas bibliotecas
// só baixam no clique: quem não gera PDF não paga por elas.
//
// Compartilhar pede um toque do usuário que ainda esteja "fresco", e gerar
// leva um segundo — por isso é em dois passos: **Gerar PDF** e, pronto,
// **Compartilhar** (WhatsApp, e-mail, Arquivos) ou **Abrir**.
import type { ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'

/** Largura de um A4 a 96 dpi: a folha (194 mm + margem) cabe nela. */
const LARGURA_PX = 794

export async function gerarPdf(folha: ReactNode): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')])

  const palco = document.createElement('div')
  palco.style.cssText = `position:fixed;left:-10000px;top:0;width:${LARGURA_PX}px;background:#fff;padding:24px 0;`
  document.body.appendChild(palco)
  const raiz = createRoot(palco)
  try {
    flushSync(() => raiz.render(folha))
    // As imagens (logomarca e assinaturas) precisam ter carregado antes da foto.
    await Promise.all(Array.from(palco.querySelectorAll('img')).map(img =>
      img.complete ? Promise.resolve() : new Promise<void>(ok => { img.onload = () => ok(); img.onerror = () => ok() })))
    await document.fonts?.ready

    // O html2canvas fotografa uma CÓPIA da página, num iframe. No celular a
    // cópia nem sempre consegue baixar o arquivo de estilo a tempo, e a folha
    // saía crua — fonte Times, sem moldura, a assinatura em tamanho natural
    // (APP-000005, 09/12). Então o CSS vai escrito dentro da cópia, e o
    // `<link>` dela sai: não há nada a baixar.
    const css = cssDaPagina()
    const canvas = await html2canvas(palco, {
      scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false,
      onclone: (copia: Document) => {
        copia.querySelectorAll('link[rel="stylesheet"]').forEach(l => l.remove())
        const estilo = copia.createElement('style')
        estilo.textContent = css
        copia.head.appendChild(estilo)
      },
    })
    const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true })
    const larguraMm = 210
    const alturaPaginaMm = 297
    const alturaTotalMm = (canvas.height / canvas.width) * larguraMm

    if (alturaTotalMm <= alturaPaginaMm) {
      pdf.addImage(canvas, 'JPEG', 0, 0, larguraMm, alturaTotalMm, undefined, 'FAST')
    } else {
      // Folha mais comprida que um A4 (muitos equipamentos): fatia em páginas.
      const pxPorPagina = Math.floor((alturaPaginaMm / larguraMm) * canvas.width)
      for (let y = 0, pagina = 0; y < canvas.height; y += pxPorPagina, pagina++) {
        const fatia = document.createElement('canvas')
        fatia.width = canvas.width
        fatia.height = Math.min(pxPorPagina, canvas.height - y)
        fatia.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, fatia.height, 0, 0, canvas.width, fatia.height)
        if (pagina > 0) pdf.addPage()
        pdf.addImage(fatia, 'JPEG', 0, 0, larguraMm, (fatia.height / fatia.width) * larguraMm, undefined, 'FAST')
      }
    }
    return pdf.output('blob')
  } finally {
    raiz.unmount()
    palco.remove()
  }
}

/** Dá para mandar o arquivo pela folha de compartilhar do aparelho? */
export function podeCompartilharArquivo(nome: string): boolean {
  try {
    const f = new File([new Blob(['x'], { type: 'application/pdf' })], nome, { type: 'application/pdf' })
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [f] })
  } catch { return false }
}

export async function compartilharPdf(blob: Blob, nome: string, texto?: string) {
  const arquivo = new File([blob], nome, { type: 'application/pdf' })
  await navigator.share({ files: [arquivo], title: nome, text: texto })
}

/** Baixa no computador; no celular abre o leitor de PDF do aparelho. */
export function abrirPdf(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** O CSS da página, em texto: as regras de todas as folhas de estilo já carregadas. */
function cssDaPagina(): string {
  const partes: string[] = []
  for (const folha of Array.from(document.styleSheets)) {
    try {
      partes.push(Array.from(folha.cssRules).map(r => r.cssText).join('\n'))
    } catch {
      // Folha de outro domínio (fonte do Google, por exemplo): o navegador não
      // deixa ler as regras. Fica de fora — a folha do documento é toda nossa.
    }
  }
  return partes.join('\n')
}
