import { describe, expect, it, vi } from 'vitest'
import { enviarPagamento } from './enviarPagamento'
import type { CorpoPagamento, Pagamento } from './tipos'

const CHAVE = '3f2b9c1e-8a4d-4f6b-9c2e-1d5a7b8c9e0f'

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

/** Uma resposta HTTP montada à mão, como o backend devolveria. */
function resposta(status: number, corpo: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

/** Um fetch falso que sempre devolve a mesma resposta (e guarda como foi chamado). */
function fetchQueResponde(r: Response) {
  return vi.fn<typeof fetch>().mockResolvedValue(r)
}

describe('enviarPagamento', () => {
  it('envia POST /api/pagamentos com a Idempotency-Key e o corpo em JSON', async () => {
    const fetchFalso = fetchQueResponde(resposta(201, PAGAMENTO))

    await enviarPagamento(CORPO, CHAVE, fetchFalso)

    expect(fetchFalso).toHaveBeenCalledOnce()
    const [url, opcoes] = fetchFalso.mock.calls[0]
    expect(url).toBe('/api/pagamentos')
    expect(opcoes?.method).toBe('POST')
    expect(opcoes?.headers).toMatchObject({
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'Idempotency-Key': CHAVE,
    })
    expect(JSON.parse(opcoes?.body as string)).toEqual(CORPO)
  })

  // ---------- resultados definitivos ----------

  it('201 → aprovado, sem replay', async () => {
    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(resposta(201, PAGAMENTO)))

    expect(resultado).toEqual({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: false })
  })

  it('201 com Idempotent-Replayed → aprovado, marcado como replay', async () => {
    const r = resposta(201, PAGAMENTO, { 'Idempotent-Replayed': 'true' })

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: true })
  })

  it('402 → recusado, com o pagamento (e o motivo) que vem dentro da resposta', async () => {
    const recusado: Pagamento = {
      ...PAGAMENTO,
      status: 'RECUSADO',
      gateway_transacao_id: null,
      motivo_recusa: 'saldo insuficiente',
    }
    const r = resposta(402, { codigo: 'PAGAMENTO_RECUSADO', erro: 'Pagamento recusado.', pagamento: recusado })

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'recusado', pagamento: recusado, replay: false })
  })

  it('422 DADOS_INVALIDOS → dados_invalidos, com o erro de cada campo', async () => {
    const campos = { valor_centavos: ['O valor deve ser no mínimo 1.'] }
    const r = resposta(422, { codigo: 'DADOS_INVALIDOS', erro: 'Dados inválidos.', campos })

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'dados_invalidos', campos })
  })

  it('422 CHAVE_REUTILIZADA → chave_reutilizada', async () => {
    const r = resposta(422, {
      codigo: 'CHAVE_REUTILIZADA',
      erro: 'Requisição inválida para esta Idempotency-Key.',
    })

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'chave_reutilizada' })
  })

  // ---------- resultados temporários (vale tentar de novo) ----------

  it('409 → em_processamento, com os segundos do Retry-After', async () => {
    const r = resposta(
      409,
      { codigo: 'EM_PROCESSAMENTO', erro: 'Requisição em processamento.' },
      { 'Retry-After': '2' },
    )

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'em_processamento', retryAfterSegundos: 2 })
  })

  it('503 → gateway_indisponivel, com os segundos do Retry-After', async () => {
    const r = resposta(
      503,
      { codigo: 'GATEWAY_INDISPONIVEL', erro: 'Serviço de pagamento indisponível.' },
      { 'Retry-After': '5' },
    )

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'gateway_indisponivel', retryAfterSegundos: 5 })
  })

  it('sem Retry-After → retryAfterSegundos null (quem decide a espera é o retry)', async () => {
    const r = resposta(503, { codigo: 'GATEWAY_INDISPONIVEL', erro: 'Serviço de pagamento indisponível.' })

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'gateway_indisponivel', retryAfterSegundos: null })
  })

  // ---------- o que não deveria acontecer ----------

  it('500 → erro_inesperado, com o status e o codigo', async () => {
    const r = resposta(500, { codigo: 'ERRO_INTERNO', erro: 'Erro interno. Tente novamente mais tarde.' })

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'erro_inesperado', status: 500, codigo: 'ERRO_INTERNO' })
  })

  it('resposta que não é JSON → erro_inesperado, sem codigo', async () => {
    const r = new Response('<html>Bad Gateway</html>', { status: 502 })

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchQueResponde(r))

    expect(resultado).toEqual({ tipo: 'erro_inesperado', status: 502, codigo: null })
  })

  it('o fetch falhou (rede caiu, servidor fora) → falha_de_rede', async () => {
    const fetchFalso = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))

    const resultado = await enviarPagamento(CORPO, CHAVE, fetchFalso)

    expect(resultado).toEqual({ tipo: 'falha_de_rede' })
  })
})
