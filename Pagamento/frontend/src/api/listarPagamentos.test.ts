import { describe, expect, it, vi } from 'vitest'
import { listarPagamentos } from './listarPagamentos'
import type { Pagamento } from './tipos'

const PAGAMENTO: Pagamento = {
  id: '9d1c3a52-0000-4000-8000-000000000001',
  pedido_id: 'PED 1/2',
  valor_centavos: 15990,
  metodo: 'PIX',
  status: 'APROVADO',
  gateway_transacao_id: 'TX-1',
  motivo_recusa: null,
}

describe('listarPagamentos', () => {
  it('busca os pagamentos do pedido, com o pedido_id codificado na URL', async () => {
    const fetchFalso = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([PAGAMENTO])))

    const pagamentos = await listarPagamentos('PED 1/2', fetchFalso)

    expect(fetchFalso.mock.calls[0][0]).toBe('/api/pagamentos?pedido_id=PED%201%2F2')
    expect(pagamentos).toEqual([PAGAMENTO])
  })

  it('resposta de erro → null', async () => {
    const fetchFalso = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 500 }))

    expect(await listarPagamentos('PED-1', fetchFalso)).toBeNull()
  })

  it('rede caiu → null', async () => {
    const fetchFalso = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))

    expect(await listarPagamentos('PED-1', fetchFalso)).toBeNull()
  })
})
