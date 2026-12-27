import { test } from 'node:test'
import { deepStrictEqual as ig, strictEqual as e } from 'node:assert'
import { lerFeitoEscrito } from './feito-escrito.ts'

test('a linha completa: OM, equipamento, patrimônio e tipo', () => {
  const [l] = lerFeitoEscrito('OM 42901 gerador 3,5kva 240915-463 manutenção')
  e(l.om, '42901'); e(l.patrimonio, '240915-463'); e(l.tipo, 'MANUTENÇÃO'); e(l.equipamento, 'GERADOR 3,5KVA'); e(l.ok, true)
})

test('do jeito que se escreve no celular: sem acento, abreviado, em qualquer ordem', () => {
  const [a, b, c] = lerFeitoEscrito('cortadora manual 260325-475 manut os 042818\ntroca motovibrador 24014-227\n  \n 2x ponteiro devolucao')
  e(a.om, '042818'); e(a.patrimonio, '260325-475'); e(a.tipo, 'MANUTENÇÃO'); e(a.equipamento, 'CORTADORA MANUAL')
  e(b.tipo, 'TROCA'); e(b.patrimonio, '24014-227'); e(b.om, null); e(b.equipamento, 'MOTOVIBRADOR')
  e(c.quantidade, 2); e(c.tipo, 'DEVOLUÇÃO'); e(c.equipamento, 'PONTEIRO'); e(c.patrimonio, null)
})

test('a OS do Sisloc sem "OM" e o número da ficha também são OM', () => {
  e(lerFeitoEscrito('042696 compactador')[0].om, '042696')
  e(lerFeitoEscrito('martelo 30kg 1541-02/26')[0].om, '1541-02/26')
  // o patrimônio não vira OM
  e(lerFeitoEscrito('martelo 250114-784')[0].om, null)
})

test('o tipo mais específico ganha do genérico', () => {
  e(lerFeitoEscrito('retorno ao cliente cortadora')[0].tipo, 'RETORNO AO CLIENTE')
  e(lerFeitoEscrito('retirada para orcamento bomba')[0].tipo, 'RETIRADA PARA ORÇAMENTO')
  e(lerFeitoEscrito('retorno bomba')[0].tipo, 'RETORNO')
  e(lerFeitoEscrito('bomba 3"')[0].tipo, null)
})

test('patrimônio escrito com PAT, o do acessório e a quantidade com "qtd"', () => {
  e(lerFeitoEscrito('pat 003 cortadora stihl')[0].patrimonio, '003')
  e(lerFeitoEscrito('carregador 250114-042(C)')[0].patrimonio, '250114-042(C)')
  e(lerFeitoEscrito('talhadeira qtd 4')[0].quantidade, 4)
})

test('linha só de palavra de tipo não dá para lançar; linhas vazias somem', () => {
  ig(lerFeitoEscrito('\n\n'), [])
  const [l] = lerFeitoEscrito('manutenção')
  e(l.ok, false)
})
