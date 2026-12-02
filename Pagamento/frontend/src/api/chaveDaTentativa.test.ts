import { beforeEach, describe, expect, it } from 'vitest'
import { deveDescartarAChave, ehDefinitivo, encerrarTentativa, obterChave } from './chaveDaTentativa'
import type { CorpoPagamento, Pagamento, ResultadoEnvio } from './tipos'

const CORPO: CorpoPagamento = { pedido_id: 'PED-1001', valor_centavos: 15990, metodo: 'PIX' }

/** Gerador de UUID previsível: chave-1, chave-2, ... */
function geradorSequencial() {
  let n = 0
  return () => `chave-${++n}`
}

describe('chave da tentativa', () => {
  let deps: { storage: Storage; gerarUuid: () => string }

  beforeEach(() => {
    sessionStorage.clear()
    deps = { storage: sessionStorage, gerarUuid: geradorSequencial() }
  })

  it('o mesmo corpo reaproveita a chave (é um retry da mesma tentativa)', () => {
    const primeira = obterChave(CORPO, deps)
    const segunda = obterChave({ ...CORPO }, deps)

    expect(primeira).toBe('chave-1')
    expect(segunda).toBe('chave-1')
  })

  it('a ordem dos campos não importa: continua sendo o mesmo corpo', () => {
    obterChave(CORPO, deps)

    const mesmoCorpoOutraOrdem = { metodo: 'PIX', valor_centavos: 15990, pedido_id: 'PED-1001' } as const

    expect(obterChave(mesmoCorpoOutraOrdem, deps)).toBe('chave-1')
  })

  it('corpo diferente gera uma chave nova, que substitui a anterior', () => {
    obterChave(CORPO, deps)

    const outroMetodo = obterChave({ ...CORPO, metodo: 'CARTAO' }, deps)
    const deVoltaAoOriginal = obterChave(CORPO, deps)

    expect(outroMetodo).toBe('chave-2')
    expect(deVoltaAoOriginal).toBe('chave-3') // a do PIX foi substituída, não fica guardada
  })

  it('depois de encerrar a tentativa, o mesmo corpo ganha uma chave nova', () => {
    obterChave(CORPO, deps)

    encerrarTentativa(deps)

    expect(obterChave(CORPO, deps)).toBe('chave-2')
  })

  it('sobrevive a um F5: a tentativa gravada no sessionStorage é reaproveitada', () => {
    obterChave(CORPO, deps)

    // A página recarregou: o módulo começa do zero, só o sessionStorage continua lá.
    const depoisDoF5 = { storage: sessionStorage, gerarUuid: () => 'nao-deveria-gerar' }

    expect(obterChave(CORPO, depoisDoF5)).toBe('chave-1')
  })

  it('conteúdo corrompido no storage não quebra: gera uma chave nova', () => {
    for (const lixo of ['{isso nao e json', '"texto"', '{"chave": 123}', 'null']) {
      sessionStorage.clear()
      sessionStorage.setItem('pagamento:tentativa', lixo)

      expect(obterChave(CORPO, deps)).toMatch(/^chave-\d+$/)
    }
  })
})

describe('ehDefinitivo', () => {
  const pagamento = {} as Pagamento

  const definitivos: ResultadoEnvio[] = [
    { tipo: 'aprovado', pagamento, replay: false },
    { tipo: 'recusado', pagamento, replay: false },
    { tipo: 'dados_invalidos', campos: {} },
    { tipo: 'chave_reutilizada' },
  ]

  // Temporários: a chave precisa ser mantida para o retry. O 500 entra aqui porque o backend
  // APAGA a chave em qualquer 5xx: repetir com a mesma chave é processado de novo, com segurança.
  const temporarios: ResultadoEnvio[] = [
    { tipo: 'em_processamento', retryAfterSegundos: 2 },
    { tipo: 'gateway_indisponivel', retryAfterSegundos: 5 },
    { tipo: 'falha_de_rede' },
    { tipo: 'erro_inesperado', status: 500, codigo: 'ERRO_INTERNO' },
  ]

  it.each(definitivos)('$tipo é definitivo: encerra a tentativa', (resultado) => {
    expect(ehDefinitivo(resultado)).toBe(true)
  })

  it.each(temporarios)('$tipo não é definitivo: a chave é mantida para o retry', (resultado) => {
    expect(ehDefinitivo(resultado)).toBe(false)
  })
})

describe('deveDescartarAChave', () => {
  const pagamento = {} as Pagamento

  // Aprovado NÃO descarta: clicar de novo com os mesmos dados manda a mesma chave e recebe
  // o replay ("já foi pago"), em vez de cobrar outra vez.
  it('aprovado mantém a chave', () => {
    expect(deveDescartarAChave({ tipo: 'aprovado', pagamento, replay: false })).toBe(false)
  })

  // Recusa e 422: tentar de novo é uma tentativa NOVA de verdade (outro cartão, dados corrigidos).
  it.each<ResultadoEnvio>([
    { tipo: 'recusado', pagamento, replay: false },
    { tipo: 'dados_invalidos', campos: {} },
    { tipo: 'chave_reutilizada' },
  ])('$tipo descarta a chave', (resultado) => {
    expect(deveDescartarAChave(resultado)).toBe(true)
  })

  it.each<ResultadoEnvio>([
    { tipo: 'em_processamento', retryAfterSegundos: 2 },
    { tipo: 'gateway_indisponivel', retryAfterSegundos: 5 },
    { tipo: 'falha_de_rede' },
    { tipo: 'erro_inesperado', status: 500, codigo: 'ERRO_INTERNO' },
  ])('$tipo (temporário) mantém a chave', (resultado) => {
    expect(deveDescartarAChave(resultado)).toBe(false)
  })
})
