import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pagar } from './pagar'
import type { CorpoPagamento, Pagamento } from './tipos'

const CORPO: CorpoPagamento = { pedido_id: 'PED-1001', valor_centavos: 15990, metodo: 'PIX' }

const PAGAMENTO: Pagamento = {
  id: '9d1c3a52-0000-4000-8000-000000000001',
  pedido_id: 'PED-1001',
  valor_centavos: 15990,
  metodo: 'PIX',
  status: 'APROVADO',
  gateway_transacao_id: 'TX-7KQ2M9XA1B3C',
  motivo_recusa: null,
}

// ---------- respostas montadas à mão ----------

const json = (status: number, corpo: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json', ...headers } })

const aprovado = () => json(201, PAGAMENTO)
const recusado = () =>
  json(402, { codigo: 'PAGAMENTO_RECUSADO', erro: 'Pagamento recusado.', pagamento: { ...PAGAMENTO, status: 'RECUSADO' } })
const emProcessamento = () => json(409, { codigo: 'EM_PROCESSAMENTO', erro: '...' }, { 'Retry-After': '2' })
const gatewayIndisponivel = () => json(503, { codigo: 'GATEWAY_INDISPONIVEL', erro: '...' }, { 'Retry-After': '5' })
const metodoNaoPermitido = () => json(405, { codigo: 'METODO_NAO_PERMITIDO', erro: '...' })
const aprovadoReplay = () => json(201, PAGAMENTO, { 'Idempotent-Replayed': 'true' })

// Respostas do GET /api/requisicoes/{chave}
const consultaConcluida = () =>
  json(200, { chave: 'chave-1', status: 'CONCLUIDO', resposta_http: 201, resposta: PAGAMENTO })
const consultaProcessando = () =>
  json(200, { chave: 'chave-1', status: 'PROCESSANDO', resposta_http: null, resposta: null })
const consultaNaoEncontrada = () => json(404, { codigo: 'NAO_ENCONTRADO', erro: 'Recurso não encontrado.' })
const REDE_CAIU = 'rede caiu' // marcador: nessa vez o fetch lança, como numa queda de rede

/** Um fetch falso que devolve, em ordem, uma resposta por chamada. */
function fetchEmSequencia(...respostas: Array<(() => Response) | typeof REDE_CAIU>) {
  const fetchFalso = vi.fn<typeof fetch>()
  for (const r of respostas) {
    if (r === REDE_CAIU) {
      fetchFalso.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    } else {
      fetchFalso.mockResolvedValueOnce(r())
    }
  }
  return fetchFalso
}

/** A Idempotency-Key enviada em cada POST (as consultas GET ficam de fora). */
function chavesEnviadas(fetchFalso: ReturnType<typeof fetchEmSequencia>): string[] {
  return fetchFalso.mock.calls
    .filter(([, opcoes]) => opcoes?.method === 'POST')
    .map(([, opcoes]) => (opcoes!.headers as Record<string, string>)['Idempotency-Key']) // POST sempre tem opções
}

const QUATRO_QUEDAS = [REDE_CAIU, REDE_CAIU, REDE_CAIU, REDE_CAIU] as const

describe('pagar', () => {
  // Espera falsa: só anota quantos segundos foram pedidos (o teste não espera de verdade).
  let esperas: number[]
  let opcoesBase: { esperar: (segundos: number) => Promise<void>; gerarUuid: () => string }

  beforeEach(() => {
    sessionStorage.clear()
    esperas = []
    let n = 0
    opcoesBase = {
      esperar: async (segundos) => {
        esperas.push(segundos)
      },
      gerarUuid: () => `chave-${++n}`,
    }
  })

  it('aprovado de primeira: uma chamada, nenhuma espera, e a chave FICA guardada', async () => {
    const fetchFalso = fetchEmSequencia(aprovado)

    const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

    expect(resultado).toEqual({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: false })
    expect(fetchFalso).toHaveBeenCalledOnce()
    expect(esperas).toEqual([])
    expect(sessionStorage.getItem('pagamento:tentativa')).not.toBeNull()
  })

  it('aprovado e pagar DE NOVO com os mesmos dados: mesma chave → o servidor devolve o replay, sem cobrar', async () => {
    await pagar(CORPO, { ...opcoesBase, fetchFn: fetchEmSequencia(aprovado) })

    const segundoClique = fetchEmSequencia(aprovadoReplay)
    const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: segundoClique })

    expect(chavesEnviadas(segundoClique)).toEqual(['chave-1'])
    expect(resultado).toMatchObject({ tipo: 'aprovado', replay: true })
  })

  it('recusado e pagar de novo: chave NOVA (é uma tentativa nova, ex.: outro cartão)', async () => {
    await pagar(CORPO, { ...opcoesBase, fetchFn: fetchEmSequencia(recusado) })

    const segundoClique = fetchEmSequencia(aprovado)
    await pagar(CORPO, { ...opcoesBase, fetchFn: segundoClique })

    expect(chavesEnviadas(segundoClique)).toEqual(['chave-2'])
  })

  it('503 e depois 201: repete com a MESMA chave, esperando o Retry-After', async () => {
    const fetchFalso = fetchEmSequencia(gatewayIndisponivel, aprovado)

    const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

    expect(resultado.tipo).toBe('aprovado')
    expect(chavesEnviadas(fetchFalso)).toEqual(['chave-1', 'chave-1'])
    expect(esperas).toEqual([5])
  })

  it('rede caiu, depois 409, depois 201: backoff de 1s e Retry-After de 2s, sempre a mesma chave', async () => {
    const fetchFalso = fetchEmSequencia(REDE_CAIU, emProcessamento, aprovado)

    const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

    expect(resultado.tipo).toBe('aprovado')
    expect(chavesEnviadas(fetchFalso)).toEqual(['chave-1', 'chave-1', 'chave-1'])
    expect(esperas).toEqual([1, 2])
  })

  it('desiste depois de 4 tentativas (backoff 1s, 2s, 4s) e MANTÉM a chave para o próximo clique', async () => {
    const fetchFalso = fetchEmSequencia(...QUATRO_QUEDAS, consultaNaoEncontrada)

    const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

    expect(resultado).toEqual({ tipo: 'falha_de_rede' })
    expect(chavesEnviadas(fetchFalso)).toHaveLength(4)
    expect(esperas).toEqual([1, 2, 4])

    // Não sabemos se o servidor recebeu: o próximo clique precisa ir com a MESMA chave.
    const depois = fetchEmSequencia(aprovado)
    await pagar(CORPO, { ...opcoesBase, fetchFn: depois })
    expect(chavesEnviadas(depois)).toEqual(['chave-1'])
  })

  it('402 é definitivo: não repete e descarta a chave', async () => {
    const fetchFalso = fetchEmSequencia(recusado)

    const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

    expect(resultado.tipo).toBe('recusado')
    expect(fetchFalso).toHaveBeenCalledOnce()
    expect(esperas).toEqual([])
    expect(sessionStorage.getItem('pagamento:tentativa')).toBeNull()
  })

  it('erro inesperado que não é 5xx (ex.: 405) não é repetido: tentar de novo não resolve', async () => {
    const fetchFalso = fetchEmSequencia(metodoNaoPermitido)

    const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

    expect(resultado).toEqual({ tipo: 'erro_inesperado', status: 405, codigo: 'METODO_NAO_PERMITIDO' })
    expect(fetchFalso).toHaveBeenCalledOnce()
  })

  it('avisa antes de cada espera: quantos segundos e qual será a próxima tentativa', async () => {
    const aoEsperar = vi.fn()
    const fetchFalso = fetchEmSequencia(REDE_CAIU, gatewayIndisponivel, aprovado)

    await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso, aoEsperar })

    expect(aoEsperar.mock.calls).toEqual([
      [1, 2], // 1s de backoff, depois vem a 2ª tentativa
      [5, 3], // 5s do Retry-After, depois vem a 3ª
    ])
  })

  it('duas chamadas ao mesmo tempo (clique duplo): a que terminou primeiro NÃO faz a outra trocar de chave', async () => {
    // A: 402 → descarta a chave (apaga do storage).
    // B: 409 → espera e repete. O retry da B precisa ir com a MESMA chave, e não com uma nova
    // (que o servidor trataria como outro pagamento). Usa a RECUSA de propósito: é um resultado
    // que apaga a chave do storage, que é o que provocava o bug.
    const recusadoReplay = () =>
      json(
        402,
        { codigo: 'PAGAMENTO_RECUSADO', erro: '...', pagamento: { ...PAGAMENTO, status: 'RECUSADO' } },
        { 'Idempotent-Replayed': 'true' },
      )
    const fetchFalso = fetchEmSequencia(recusado, emProcessamento, recusadoReplay)

    const [a, b] = await Promise.all([
      pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso }),
      pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso }),
    ])

    expect(chavesEnviadas(fetchFalso)).toEqual(['chave-1', 'chave-1', 'chave-1'])
    expect(a).toMatchObject({ tipo: 'recusado', replay: false })
    expect(b).toMatchObject({ tipo: 'recusado', replay: true })
  })

  // ---------- consulta de segurança (tentativas esgotadas) ----------

  describe('quando as tentativas acabam, consulta a chave antes de desistir', () => {
    it('CONCLUIDO → devolve o resultado guardado (replay); aprovado, a chave fica guardada', async () => {
      const fetchFalso = fetchEmSequencia(...QUATRO_QUEDAS, consultaConcluida)

      const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

      expect(resultado).toEqual({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: true })
      expect(fetchFalso.mock.calls[4][0]).toBe('/api/requisicoes/chave-1') // a 5ª chamada é a consulta
      expect(sessionStorage.getItem('pagamento:tentativa')).not.toBeNull()
    })

    it('FALHOU com recusa → devolve a recusa guardada e descarta a chave', async () => {
      const consultaRecusada = () =>
        json(200, {
          chave: 'chave-1',
          status: 'FALHOU',
          resposta_http: 402,
          resposta: { codigo: 'PAGAMENTO_RECUSADO', erro: '...', pagamento: { ...PAGAMENTO, status: 'RECUSADO' } },
        })
      const fetchFalso = fetchEmSequencia(...QUATRO_QUEDAS, consultaRecusada)

      const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

      expect(resultado).toMatchObject({ tipo: 'recusado', replay: true })
      expect(sessionStorage.getItem('pagamento:tentativa')).toBeNull()
    })

    it('PROCESSANDO → em_processamento, e a chave fica guardada', async () => {
      const fetchFalso = fetchEmSequencia(...QUATRO_QUEDAS, consultaProcessando)

      const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

      expect(resultado).toEqual({ tipo: 'em_processamento', retryAfterSegundos: null })
      expect(sessionStorage.getItem('pagamento:tentativa')).not.toBeNull()
    })

    it('404 (a chave nunca chegou ou foi liberada) → o último resultado, e a chave fica guardada', async () => {
      const fetchFalso = fetchEmSequencia(...QUATRO_QUEDAS, consultaNaoEncontrada)

      const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

      expect(resultado).toEqual({ tipo: 'falha_de_rede' })
      expect(sessionStorage.getItem('pagamento:tentativa')).not.toBeNull()
    })

    it('a consulta também falhou → o último resultado', async () => {
      const fetchFalso = fetchEmSequencia(...QUATRO_QUEDAS, REDE_CAIU)

      const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso })

      expect(resultado).toEqual({ tipo: 'falha_de_rede' })
    })
  })

  // ---------- eventos (alimentam a linha do tempo) ----------

  it('avisa cada tentativa e a consulta, em ordem', async () => {
    const eventos: unknown[] = []
    const fetchFalso = fetchEmSequencia(REDE_CAIU, gatewayIndisponivel, REDE_CAIU, REDE_CAIU, consultaConcluida)

    await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso, aoAcontecer: (e) => eventos.push(e) })

    expect(eventos).toEqual([
      { tipo: 'tentativa', numero: 1, chave: 'chave-1', resultado: { tipo: 'falha_de_rede' }, simulado: false },
      {
        tipo: 'tentativa',
        numero: 2,
        chave: 'chave-1',
        resultado: { tipo: 'gateway_indisponivel', retryAfterSegundos: 5 },
        simulado: false,
      },
      { tipo: 'tentativa', numero: 3, chave: 'chave-1', resultado: { tipo: 'falha_de_rede' }, simulado: false },
      { tipo: 'tentativa', numero: 4, chave: 'chave-1', resultado: { tipo: 'falha_de_rede' }, simulado: false },
      { tipo: 'consulta', chave: 'chave-1', resultado: { tipo: 'aprovado', pagamento: PAGAMENTO, replay: true } },
    ])
  })

  // ---------- simulações da demonstração ----------

  describe('simulações', () => {
    it('perderResposta: o servidor processa, a resposta é descartada, e o retry recebe o replay', async () => {
      const eventos: Array<{ simulado?: boolean; resultado: unknown }> = []
      const fetchFalso = fetchEmSequencia(aprovado, aprovadoReplay)

      const resultado = await pagar(CORPO, {
        ...opcoesBase,
        fetchFn: fetchFalso,
        perderResposta: true,
        aoAcontecer: (e) => eventos.push(e as (typeof eventos)[number]),
      })

      expect(resultado).toEqual({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: true })
      expect(chavesEnviadas(fetchFalso)).toEqual(['chave-1', 'chave-1']) // o servidor reconhece a chave
      expect(eventos[0]).toMatchObject({ resultado: { tipo: 'falha_de_rede' }, simulado: true })
      expect(eventos[1]).toMatchObject({ simulado: false })
    })

    it('perderResposta só afeta a 1ª tentativa', async () => {
      const fetchFalso = fetchEmSequencia(aprovado, gatewayIndisponivel, aprovadoReplay)

      const resultado = await pagar(CORPO, { ...opcoesBase, fetchFn: fetchFalso, perderResposta: true })

      expect(resultado.tipo).toBe('aprovado') // a 503 da 2ª tentativa NÃO foi descartada: houve espera de 5s
      expect(esperas).toEqual([1, 5])
    })

    it('chaveNovaACadaRetry (o jeito errado): cada retry vai com uma chave nova', async () => {
      // O servidor não tem como saber que é o mesmo pagamento: processa as duas (cobrança dupla).
      const fetchFalso = fetchEmSequencia(aprovado, aprovado)

      const resultado = await pagar(CORPO, {
        ...opcoesBase,
        fetchFn: fetchFalso,
        perderResposta: true,
        chaveNovaACadaRetry: true,
      })

      expect(chavesEnviadas(fetchFalso)).toEqual(['chave-1', 'chave-2'])
      expect(resultado).toEqual({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: false })
    })
  })
})
