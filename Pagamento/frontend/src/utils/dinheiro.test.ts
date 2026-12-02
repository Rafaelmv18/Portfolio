import { describe, expect, it } from 'vitest'
import { centavosParaReais, reaisParaCentavos, trocarCentavos } from './dinheiro'

describe('reaisParaCentavos', () => {
  it.each([
    ['159,90', 15990],
    ['159.90', 15990],
    ['159', 15900],
    ['1.234,56', 123456],
    [' 0,10 ', 10],
    ['0,07', 7], // sem erro de float: 0.07 * 100 = 7.000000000000001
  ])('%s → %i centavos', (texto, centavos) => {
    expect(reaisParaCentavos(texto)).toBe(centavos)
  })

  it.each(['', 'abc', '12,3,4'])('texto inválido (%s) → NaN (quem valida é o backend)', (texto) => {
    expect(reaisParaCentavos(texto)).toBeNaN()
  })
})

describe('centavosParaReais', () => {
  it('formata em reais', () => {
    expect(centavosParaReais(15990)).toBe('R$ 159,90')
  })
})

describe('trocarCentavos', () => {
  it('mantém os reais e troca só os centavos', () => {
    expect(trocarCentavos('159,90', 2)).toBe('159,02')
  })

  it('valor inválido → usa 100 reais', () => {
    expect(trocarCentavos('abc', 3)).toBe('100,03')
  })
})
