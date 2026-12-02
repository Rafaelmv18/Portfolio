import type { Pagamento } from './tipos'

/**
 * GET /api/pagamentos?pedido_id=...: todos os pagamentos do pedido (inclusive recusados).
 * É o que prova, na demo, se houve UM pagamento ou mais. Falhou → null.
 */
export async function listarPagamentos(
  pedidoId: string,
  fetchFn: typeof fetch = fetch,
): Promise<Pagamento[] | null> {
  try {
    const resposta = await fetchFn(`/api/pagamentos?pedido_id=${encodeURIComponent(pedidoId)}`, {
      headers: { Accept: 'application/json' },
    })
    return resposta.ok ? ((await resposta.json()) as Pagamento[]) : null
  } catch {
    return null
  }
}
