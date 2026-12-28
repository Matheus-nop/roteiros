import { test } from 'node:test'
import { strictEqual as e, ok } from 'node:assert'
import { avaliarDia, deslocamento, paradasDe, parametrosCompletos, paraHora, PARAMETROS_PADRAO as P, simular, melhorOrdem } from './nop.ts'
import type { Demanda, Tecnico } from './types.ts'

let n = 0
function d(tecnico: string, cliente: string, local: string, tipo: Demanda['tipo'], extra: Partial<Demanda> = {}): Demanda {
  n++
  return {
    id: `d${n}`, numero: n, om: `OS${n}`, cliente_id: null, cliente_nome: cliente, local, tipo,
    equipamento_id: null, equipamento_nome: 'EQUIP', patrimonio: `P-${n}`, quantidade: 1, unidade: null,
    tecnico_id: tecnico, veiculo: `VEIC-${tecnico}`, data_abertura: null, data_planejada: '2026-12-29', data_reagendada: null,
    status: 'ROTEIRIZADO', status_separacao: 'NAO_SEPARADO', separado_por: null, data_separacao: null,
    conferencia: 'NAO_CONFERIDO', conferido_por: null, conferido_em: null, divergencia: null,
    ordem_parada: n * 10, origem: null, herdado_de_pendencia: false, observacao: null, finalizado_em: null,
    created_at: '', updated_at: '', created_by: null, ...extra,
  }
}
const vezes = (k: number, f: () => Demanda) => Array.from({ length: k }, f)
const tec = (id: string, nome: string): Tecnico => ({ id, nome, veiculo_padrao: `VEIC-${id}`, ativo: true, cor: null })
const TECNICOS = [tec('igor', 'Igor'), tec('rafael', 'Rafael'), tec('victor', 'Victor'), tec('adonai', 'Adonai')]

// O dia 29/12 que o PCM montou.
const IGOR = [
  d('igor', 'DRACHMA MND', 'CORDOVIL - ZONA NORTE', 'MANUTENÇÃO'),
  d('igor', 'OPÇÃO PENHA', 'VILA DA PENHA - ZONA NORTE', 'RETIRADA', { patrimonio: null }),
  ...vezes(4, () => d('igor', 'AGUAS DO RIO 4 SPE S.A', 'PENHA - ZONA NORTE', 'MANUTENÇÃO')),
  ...vezes(2, () => d('igor', 'AEGEA SANEAMENTO E PARTICIPACOES S.A.', 'PENHA - CAV', 'MANUTENÇÃO')),
  d('igor', 'AGUAS DO RIO 4 SPE S.A', 'VILA KOSMOS - ZONA NORTE', 'RETORNO AO CLIENTE'),
  d('igor', 'AGUAS DO RIO 4 SPE S.A', 'ILHA DO GOVERNADOR - ZONA NORTE', 'MANUTENÇÃO'),
]
const RAFAEL = [
  ...vezes(13, () => d('rafael', 'AGUAS DO RIO 1 SPE S.A', 'SÃO GONÇALO - LESTE', 'MANUTENÇÃO', { pendente_desde: '2026-12-22T10:00:00-03:00' })),
  ...vezes(21, () => d('rafael', 'AEGEA SANEAMENTO E PARTICIPACOES S.A.', 'SETORIZADA - SÃO GONÇALO - LESTE - BLOCO 1 - VCG', 'MANUTENÇÃO', { pendente_desde: '2026-12-23T10:00:00-03:00' })),
]
const VICTOR = [
  ...vezes(2, () => d('victor', 'AGUAS DO RIO 4 SPE S.A', 'QUEIMADOS - BAIXADA', 'MANUTENÇÃO')),
  ...vezes(4, () => d('victor', 'AEGEA SANEAMENTO E PARTICIPACOES S.A.', 'NOVA IGUAÇU - BAIXADA', 'MANUTENÇÃO')),
  d('victor', 'UNIÃO NORTE', 'NOVA IGUAÇU - BAIXADA', 'DEVOLUÇÃO', { om: '1541-02/26' }),
  d('victor', 'UNIÃO NORTE', 'NOVA IGUAÇU - BAIXADA', 'DEVOLUÇÃO', { om: '1541-02/26', patrimonio: null, quantidade: 4 }),
  d('victor', 'UNIÃO NORTE', 'NOVA IGUAÇU - BAIXADA', 'DEVOLUÇÃO', { om: '1541-02/26', patrimonio: null, quantidade: 4 }),
  d('victor', 'AGUAS DO RIO 4 SPE S.A', 'NILÓPOLIS - BAIXADA', 'MANUTENÇÃO'),
]
const HOJE = new Date('2026-12-27T12:00:00-03:00')

test('os parâmetros: o padrão é o combinado e o que vem torto do banco fica no padrão', () => {
  e(P.inicio, '07:00'); e(P.fim, '16:30'); e(P.almocoMin, 60); e(P.porTipo['MANUTENÇÃO'], 15); e(P.porTipo.TROCA, 30)
  const p = parametrosCompletos({ almocoMin: -5, fim: 'tarde', porTipo: { TROCA: 40 } as never })
  e(p.almocoMin, 60); e(p.fim, '16:30'); e(p.porTipo.TROCA, 40); e(p.porTipo['MANUTENÇÃO'], 15)
})

test('o deslocamento: mesma região é o tempo fixo; a Leste é bem mais longe que a Zona Norte', () => {
  e(deslocamento('ZONA_NORTE', 'ZONA_NORTE', P), 20)
  const zn = deslocamento('BASE', 'ZONA_NORTE', P)
  const leste = deslocamento('BASE', 'LESTE', P)
  ok(zn >= 30 && zn <= 70, `base→Zona Norte ${zn}`)
  ok(leste >= 70 && leste <= 130, `base→Leste ${leste}`)
  ok(leste > zn)
  e(deslocamento('BASE', 'OUTRAS', P), 40)
})

test('o acessório da mesma OS quase não pesa; a parada soma o tempo dela', () => {
  const uniao = paradasDe(VICTOR).find(ps => ps[0].cliente_nome === 'UNIÃO NORTE')!
  const s = simular([uniao], P)
  // 10 da parada + 15 da máquina + 2 + 2 dos acessórios
  e(s.paradas[0].atendimentoMin, 29)
})

test('dia 29: Igor e Victor cabem; Rafael, com 34 em São Gonçalo, não', () => {
  const dia = avaliarDia('2026-12-29', [...IGOR, ...RAFAEL, ...VICTOR], TECNICOS, P, HOJE)
  const de = (nome: string) => dia.roteiros.find(r => r.tecnico === nome)!
  e(de('Igor').sim.situacao, 'ok')
  e(de('Victor').sim.situacao, 'ok')
  e(de('Rafael').sim.situacao, 'estoura')
  ok(de('Rafael').sim.chegadaNaBase > 19 * 60, `Rafael volta às ${paraHora(de('Rafael').sim.chegadaNaBase)}`)
  // O almoço entra, uma vez só, para quem está na rua à tarde; quem volta de manhã almoça na base.
  e(de('Igor').sim.almocoMin, 60)
  e(de('Victor').sim.almocoMin, 0)
  ok(de('Victor').sim.chegadaNaBase < 12 * 60, `Victor volta às ${paraHora(de('Victor').sim.chegadaNaBase)}`)
  // As reagendadas do Rafael passariam das 16:30: o NOP avisa.
  ok(de('Rafael').avisos.some(a => a.texto.includes('reagendado')), JSON.stringify(de('Rafael').avisos))
  // Adonai está livre no dia, e a AEGEA de São Gonçalo (21) cabe no dia dele: é a sugestão.
  e(dia.livres.map(t => t.nome).join(), 'Adonai')
  const mover = dia.sugestoes.find(s => s.tipo === 'mover')
  ok(mover?.tipo === 'mover', JSON.stringify(dia.sugestoes.map(s => s.texto)))
  if (mover?.tipo !== 'mover') return
  e(mover.paraTecnicoId, 'adonai')
  e(mover.itens.length, 21)
  ok(mover.texto.includes('cabe'), mover.texto)
})

test('dia 29 sem ninguém livre: nenhuma parada inteira do Rafael cabe; sugere dividir, dizendo quantos tirar', () => {
  const dia = avaliarDia('2026-12-29', [...IGOR, ...RAFAEL, ...VICTOR], TECNICOS.filter(t => t.id !== 'adonai'), P, HOJE)
  const div = dia.sugestoes.find(s => s.tipo === 'dividir')
  ok(div && div.texto.includes('Rafael') && /tirar \d+/.test(div.texto), JSON.stringify(dia.sugestoes.map(s => s.texto)))
})

test('o zigue-zague aparece, e a melhor ordem o desfaz', () => {
  const ida = [
    d('victor', 'A', 'MÉIER - ZONA NORTE', 'ENTREGA'),
    d('victor', 'B', 'NITERÓI - LESTE', 'ENTREGA'),
    d('victor', 'C', 'PENHA - ZONA NORTE', 'ENTREGA'),
    d('victor', 'D', 'SÃO GONÇALO - LESTE', 'ENTREGA'),
  ]
  const dia = avaliarDia('2026-12-29', ida, TECNICOS, P, HOJE)
  const r = dia.roteiros[0]
  ok(r.avisos.some(a => a.texto.includes('zigue-zague')), JSON.stringify(r.avisos))
  const nova = melhorOrdem(paradasDe(ida), P).map(ps => ps[0].cliente_nome)
  // Zona Norte junta, Leste junta.
  ok(Math.abs(nova.indexOf('A') - nova.indexOf('C')) === 1 && Math.abs(nova.indexOf('B') - nova.indexOf('D')) === 1, nova.join())
  ok(dia.sugestoes.some(s => s.tipo === 'reordenar'), JSON.stringify(dia.sugestoes.map(s => s.texto)))
})

test('estourou: passa a parada do fim para quem tem folga, com a rota dele já arrumada', () => {
  const cheio = [
    ...vezes(20, () => d('igor', 'CLIENTE GRANDE', 'PENHA - ZONA NORTE', 'MANUTENÇÃO')),
    ...vezes(8, () => d('igor', 'CLIENTE PEQUENO', 'NOVA IGUAÇU - BAIXADA', 'MANUTENÇÃO')),
  ]
  const leve = [d('victor', 'OUTRO', 'MESQUITA - BAIXADA', 'ENTREGA')]
  const dia = avaliarDia('2026-12-29', [...cheio, ...leve], TECNICOS.filter(t => t.id !== 'adonai' && t.id !== 'rafael'), P, HOJE)
  const igor = dia.roteiros.find(r => r.tecnico === 'Igor')!
  e(igor.sim.situacao, 'estoura')
  const mover = dia.sugestoes.find(s => s.tipo === 'mover')
  ok(mover && mover.tipo === 'mover', JSON.stringify(dia.sugestoes.map(s => s.texto)))
  if (mover?.tipo !== 'mover') return
  e(mover.paraTecnicoId, 'victor')
  e(mover.paraVeiculo, 'VEIC-victor')
  e(mover.itens[0].cliente_nome, 'CLIENTE PEQUENO')
  e(mover.aplicavel, true)
  e(mover.novaOrdemDoOutro.flat().length, 9)
})

test('parada já separada: sugere, mas não aplica sozinho', () => {
  const cheio = [
    ...vezes(20, () => d('igor', 'CLIENTE GRANDE', 'PENHA - ZONA NORTE', 'MANUTENÇÃO')),
    ...vezes(8, () => d('igor', 'CLIENTE PEQUENO', 'NOVA IGUAÇU - BAIXADA', 'MANUTENÇÃO', { status_separacao: 'SEPARADO' })),
  ]
  const dia = avaliarDia('2026-12-29', cheio, TECNICOS.filter(t => t.id === 'igor' || t.id === 'victor'), P, HOJE)
  const mover = dia.sugestoes.find(s => s.tipo === 'mover')
  ok(mover?.tipo === 'mover' && !mover.aplicavel && !!mover.motivoSemAplicar)
})

test('dois técnicos no mesmo local e o mesmo veículo em dois roteiros viram aviso do dia', () => {
  const a = d('igor', 'AGUAS DO RIO', 'PENHA - ZONA NORTE', 'ENTREGA', { veiculo: 'STRADA' })
  const b = d('victor', 'AGUAS DO RIO', 'PENHA - ZONA NORTE', 'ENTREGA', { veiculo: 'STRADA' })
  const dia = avaliarDia('2026-12-29', [a, b], TECNICOS, P, HOJE)
  ok(dia.avisosDoDia.some(x => x.texto.includes('2 roteiros')))
  ok(dia.avisosDoDia.some(x => x.texto.includes('STRADA')))
})

test('a montagem usa a saída de cada técnico quando ela existe', () => {
  const p = parametrosCompletos({ saidaPorTecnico: { igor: '07:45', victor: 'cedo' } as never })
  e(p.saidaPorTecnico.igor, '07:45'); e(p.saidaPorTecnico.victor, undefined)
  const av = avaliarDia('2026-12-29', [...IGOR, ...VICTOR], TECNICOS, p, HOJE)
  const ig = av.roteiros.find(r => r.tecnicoId === 'igor')!
  const vi = av.roteiros.find(r => r.tecnicoId === 'victor')!
  e(ig.saida, '07:45'); e(vi.saida, '07:00')
  const semSaida = avaliarDia('2026-12-29', IGOR, TECNICOS, P, HOJE).roteiros[0]
  e(ig.sim.chegadaNaBase - semSaida.sim.chegadaNaBase >= 45, true)
})
