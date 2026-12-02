import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import type { ResultadoEnvio } from './api/tipos'

const pagarFalso = () => vi.fn(async (): Promise<ResultadoEnvio> => ({ tipo: 'falha_de_rede' }))

function renderizar(pagar = pagarFalso()) {
  let n = 1000
  render(<App pagar={pagar} gerarPedido={() => `PED-${++n}`} />)
  return { pagar, usuario: userEvent.setup() }
}

describe('App', () => {
  it('mostra o título da demonstração', () => {
    renderizar()

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pagamentos com idempotência' }),
    ).toBeInTheDocument()
  })

  it('"Novo pedido" troca o número do pedido', async () => {
    const { usuario } = renderizar()
    expect(screen.getByText('PED-1001')).toBeInTheDocument()

    await usuario.click(screen.getByRole('button', { name: 'Novo pedido' }))

    expect(screen.getByText('PED-1002')).toBeInTheDocument()
  })

  it('o interruptor do painel chega ao pagamento do checkout', async () => {
    const { pagar, usuario } = renderizar()

    await usuario.click(screen.getByRole('switch', { name: 'Simular queda de rede' }))
    await usuario.click(screen.getByRole('button', { name: 'Pagar' }))

    expect(pagar).toHaveBeenCalledWith(
      expect.objectContaining({ pedido_id: 'PED-1001' }),
      expect.objectContaining({ perderResposta: true, chaveNovaACadaRetry: false }),
    )
  })
})
