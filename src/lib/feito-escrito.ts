// A leitura do feito no local escrito pelo técnico (0035).
//
// A leitura do que ele escreve é do próprio app, sem IA de fora: uma linha por
// equipamento, e cada linha diz o que reconheceu (OM, patrimônio, tipo,
// quantidade, equipamento) para ele conferir antes de lançar. O que não se
// reconhece não some: a linha fica marcada para ele corrigir.
import { normalizar } from './format.ts'
import type { Tipo } from './types.ts'

export interface LinhaEscrita {
  original: string
  om: string | null
  patrimonio: string | null
  equipamento: string | null
  tipo: Tipo | null
  quantidade: number
  /** Tem ao menos OM, patrimônio ou equipamento: dá para lançar. */
  ok: boolean
}

/** Palavra do técnico → tipo. A ordem importa: "retorno ao cliente" antes de "retorno". */
const PALAVRAS_DO_TIPO: [RegExp, Tipo][] = [
  [/\bRETIRADA\s+(PARA\s+|P\/?\s*)?ORCAMENTO\b|\bORCAMENTO\b/, 'RETIRADA PARA ORÇAMENTO'],
  [/\bRETORNO\s+(AO\s+)?CLIENTE\b/, 'RETORNO AO CLIENTE'],
  [/\bSOMENTE\s+ASSINATURA\b/, 'SOMENTE ASSINATURA'],
  [/\bMANUT\w*|\bMNT\b|\bCONSERTO\b|\bREPARO\b/, 'MANUTENÇÃO'],
  [/\bTROCA\w*|\bSUBSTITU\w*/, 'TROCA'],
  [/\bENTREGA\w*/, 'ENTREGA'],
  [/\bLOCACAO\b|\bLOCADO\b/, 'LOCACAO'],
  [/\bDEVOLU\w*/, 'DEVOLUÇÃO'],
  [/\bRETIRADA\b|\bRETIREI\b|\bRECOLH\w*/, 'RETIRADA'],
  [/\bRETORNO\b/, 'RETORNO'],
  [/\bASSINATURA\b/, 'ASSINATURA'],
  [/\bTREINAMENTO\b/, 'TREINAMENTO'],
  [/\bIDENTIFICA\w*/, 'IDENTIFICAÇÃO'],
]

/** O patrimônio da casa: 240915-463, 23088-115, 250114-042(C). */
const PATRIMONIO = /\b(\d{4,6}-\d{2,4}(?:\([A-Z]\))?)(?![\d/])/

/** Lê o que o técnico escreveu, uma linha por equipamento. */
export function lerFeitoEscrito(texto: string): LinhaEscrita[] {
  return texto
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(original => {
      // Trabalha sobre a versão sem acento e em maiúsculas, mas devolve o texto do técnico.
      let resto = ` ${normalizar(original).toUpperCase()} `
      let tipo: Tipo | null = null
      for (const [re, t] of PALAVRAS_DO_TIPO) {
        if (re.test(resto)) {
          tipo = t
          resto = resto.replace(re, ' ')
          break
        }
      }
      let quantidade = 1
      const q = /\b(?:QTD|QTDE|QUANT\w*)\s*[:.]?\s*(\d+)\b|\b(\d+)\s*(?:X|UN|UND|UNID\w*|PCS?|PECAS?)\b/.exec(resto)
      if (q) {
        quantidade = Math.max(1, Number(q[1] ?? q[2]))
        resto = resto.replace(q[0], ' ')
      }
      let patrimonio: string | null = null
      const pExplicito = /\bPAT\w*\s*[:.#]?\s*([0-9A-Z][0-9A-Z()-]*)/.exec(resto)
      const pFormato = PATRIMONIO.exec(resto)
      if (pExplicito) {
        patrimonio = pExplicito[1]
        resto = resto.replace(pExplicito[0], ' ')
      } else if (pFormato) {
        patrimonio = pFormato[1]
        resto = resto.replace(pFormato[0], ' ')
      }
      let om: string | null = null
      const oExplicita = /\b(?:OM|OS|O\.S\.?)\s*[:.#Nº°-]*\s*(\d[\d./-]*\d|\d)\b/.exec(resto)
      // Sem "OM": o número da OS do Sisloc (042696) ou o da ficha (1541-02/26).
      const oFormato = /\b(0\d{5}|\d{3,6}-\d{2}\/\d{2})\b/.exec(resto)
      if (oExplicita) {
        om = oExplicita[1]
        resto = resto.replace(oExplicita[0], ' ')
      } else if (oFormato) {
        om = oFormato[1]
        resto = resto.replace(oFormato[0], ' ')
      }
      // A vírgula de "3,5KVA" fica; a que separa ("gerador, cortadora") sai.
      const equipamento = resto.replace(/[·|;]+|,(?=\s|$)/g, ' ').replace(/\s+-\s+/g, ' ').replace(/\s+/g, ' ').trim() || null
      return { original, om, patrimonio, equipamento, tipo, quantidade, ok: !!(om || patrimonio || equipamento) }
    })
}
