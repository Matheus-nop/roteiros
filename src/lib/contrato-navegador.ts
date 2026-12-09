// O contrato em PDF no navegador: carrega o leitor (pdfjs) e o carimbo
// (pdf-lib) só quando um contrato aparece na tela — quem não mexe em contrato
// não baixa nada disso. A conta mora em `contrato.ts`.
import { acharAncoras, base64ParaBytes, bytesParaBase64, extrairTexto, montarContrato, type Ancoras, type Assinador, type LeitorPdf } from './contrato-pdf'

type Pdfjs = Omit<LeitorPdf, 'getDocument'> & {
  GlobalWorkerOptions: { workerSrc: string }
  getDocument(src: { data: Uint8Array }): { promise: Promise<{
    numPages: number
    getPage(n: number): Promise<{
      getViewport(o: { scale: number }): { width: number; height: number }
      getTextContent(): Promise<{ items: unknown[] }>
      render(o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }): { promise: Promise<void> }
    }>
    destroy(): Promise<void>
  }> }
}

let pdfjsPromessa: Promise<Pdfjs> | null = null
/** O pdfjs "legacy": o de sempre, com os remendos para o Safari de iPhone mais velho. */
export function carregarPdfjs(): Promise<Pdfjs> {
  pdfjsPromessa ??= (async () => {
    const [lib, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ])
    const pdfjs = lib as unknown as Pdfjs
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })()
  return pdfjsPromessa
}

const ancorasGuardadas = new Map<string, Promise<Ancoras>>()
/** Os lugares de assinar de um PDF — uma vez por PDF, mesmo que a tela redesenhe. */
export function ancorasDoPdf(base64: string): Promise<Ancoras> {
  const chave = `${base64.length}:${base64.slice(-64)}`
  let p = ancorasGuardadas.get(chave)
  if (!p) {
    p = (async () => {
      const { itens, paginas } = await extrairTexto(await carregarPdfjs(), base64ParaBytes(base64))
      return acharAncoras(itens, paginas)
    })()
    ancorasGuardadas.set(chave, p)
    p.catch(() => ancorasGuardadas.delete(chave))
  }
  return p
}

async function sha256(bytes: Uint8Array): Promise<string | null> {
  try {
    const h = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
    return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('')
  } catch { return null }
}

export interface ContratoLido {
  base64: string
  nome: string
  sha256: string | null
  paginas: number
  ancoras: Ancoras
}

/** O PDF que a pessoa escolheu: confere que é PDF, lê os lugares e o número. */
export async function lerArquivoDeContrato(arquivo: File): Promise<ContratoLido> {
  if (arquivo.size > 10 * 1024 * 1024) throw new Error('O PDF passa de 10 MB. Gere o contrato de novo no CRM, ou mande sem as fotos.')
  const bytes = new Uint8Array(await arquivo.arrayBuffer())
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Este arquivo não é um PDF.')
  const base64 = bytesParaBase64(bytes)
  const pdfjs = await carregarPdfjs()
  const { itens, paginas } = await extrairTexto(pdfjs, bytes)
  const ancoras = acharAncoras(itens, paginas)
  ancorasGuardadas.set(`${base64.length}:${base64.slice(-64)}`, Promise.resolve(ancoras))
  return { base64, nome: arquivo.name, sha256: await sha256(bytes), paginas: paginas.length, ancoras }
}

const recortes = new Map<string, Promise<string>>()
/**
 * A assinatura sem a margem vazia do quadro de assinar: no contrato ela tem
 * de caber numa linha de 9 mm, e o quadro tem o traço perdido no meio de
 * muito branco.
 */
export function recortarAssinatura(png: string): Promise<string> {
  let p = recortes.get(png)
  if (!p) {
    p = new Promise<string>(ok => {
      const img = new Image()
      img.onload = () => {
        const c = document.createElement('canvas')
        c.width = img.naturalWidth; c.height = img.naturalHeight
        const ctx = c.getContext('2d')
        if (!ctx) return ok(png)
        ctx.drawImage(img, 0, 0)
        const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height)
        let x0 = width, y0 = height, x1 = -1, y1 = -1
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          // Traço: não transparente e não branco.
          if (data[i + 3] > 20 && !(data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240)) {
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
          }
        }
        if (x1 < 0) return ok(png)
        const folga = 6
        x0 = Math.max(0, x0 - folga); y0 = Math.max(0, y0 - folga)
        x1 = Math.min(width - 1, x1 + folga); y1 = Math.min(height - 1, y1 + folga)
        const r = document.createElement('canvas')
        r.width = x1 - x0 + 1; r.height = y1 - y0 + 1
        r.getContext('2d')!.drawImage(c, x0, y0, r.width, r.height, 0, 0, r.width, r.height)
        ok(r.toDataURL('image/png'))
      }
      img.onerror = () => ok(png)
      img.src = png
    })
    recortes.set(png, p)
  }
  return p
}

export interface PedidoDeContrato {
  base64: string
  sha256: string | null
  nosso: Assinador
  cliente: Assinador
  numeroApp: string
  emitidoEm: string | null
  marcarLugares?: boolean
}

/** O contrato com as assinaturas nos lugares e a página do registro. */
export async function gerarContrato(p: PedidoDeContrato): Promise<Blob> {
  const [ancoras, nosso, cliente] = await Promise.all([
    ancorasDoPdf(p.base64),
    p.nosso.assinatura ? recortarAssinatura(p.nosso.assinatura) : Promise.resolve(null),
    p.cliente.assinatura ? recortarAssinatura(p.cliente.assinatura) : Promise.resolve(null),
  ])
  const bytes = await montarContrato({
    pdf: base64ParaBytes(p.base64), ancoras, nosso: p.nosso, cliente: p.cliente, numeroApp: p.numeroApp,
    emitidoEm: p.emitidoEm, hash: p.sha256, marcarLugares: p.marcarLugares, imagens: { nosso, cliente },
  })
  return new Blob([bytes as unknown as ArrayBuffer], { type: 'application/pdf' })
}

/** As páginas do PDF em imagem, para mostrar na tela (o PDF dentro de iframe não abre no celular). */
export async function paginasEmImagem(pdf: Blob, larguraCss: number): Promise<string[]> {
  const pdfjs = await carregarPdfjs()
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()) }).promise
  try {
    const out: string[] = []
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    for (let n = 1; n <= doc.numPages; n++) {
      const pg = await doc.getPage(n)
      const base = pg.getViewport({ scale: 1 })
      const vp = pg.getViewport({ scale: (larguraCss / base.width) * dpr })
      const c = document.createElement('canvas')
      c.width = Math.round(vp.width); c.height = Math.round(vp.height)
      const ctx = c.getContext('2d')!
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height)
      await pg.render({ canvasContext: ctx, viewport: vp }).promise
      out.push(c.toDataURL('image/jpeg', 0.88))
    }
    return out
  } finally {
    await doc.destroy()
  }
}

/** Imprimir o PDF: num quadro escondido, que o navegador imprime como PDF de verdade. */
export function imprimirPdf(pdf: Blob) {
  const url = URL.createObjectURL(pdf)
  const quadro = document.createElement('iframe')
  quadro.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0'
  quadro.src = url
  quadro.onload = () => {
    try { quadro.contentWindow?.focus(); quadro.contentWindow?.print() }
    catch { window.open(url, '_blank') }
    setTimeout(() => { quadro.remove(); URL.revokeObjectURL(url) }, 60_000)
  }
  document.body.appendChild(quadro)
}
