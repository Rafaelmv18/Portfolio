import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import type { OpcoesPagar } from './api/pagar'
import type { CorpoPagamento, Pagamento, ResultadoEnvio } from './api/tipos'

const PAGAMENTO = { id: '9d1c3a52-0000-4000-8000-000000000001', status: 'APROVADO' } as Pagamento

/** Um pagar falso que avisa UMA tentativa aprovada (como o de verdade faria) e termina. */
const pagarFalso = () =>
  vi.fn(async (_corpo: CorpoPagamento, opcoes?: OpcoesPagar): Promise<ResultadoEnvio> => {
    const resultado: ResultadoEnvio = { tipo: 'aprovado', pagamento: PAGAMENTO, replay: false }
    opcoes?.aoAcontecer?.({ tipo: 'tentativa', numero: 1, chave: '3f2b9c1e-aaaa', resultado, simulado: false })
    return resultado
  })

function renderizar(pagar = pagarFalso(), listar = vi.fn(async (): Promise<Pagamento[] | null> => [])) {
  let n = 1000
  render(<App pagar={pagar} listar={listar} gerarPedido={() => `PED-${++n}`} />)
  return { pagar, listar, usuario: userEvent.setup() }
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

  it('depois de pagar: a tentativa aparece na linha do tempo e o histórico é recarregado', async () => {
    const { listar, usuario } = renderizar()
    await waitFor(() => expect(listar).toHaveBeenCalledTimes(1)) // carga inicial do histórico
    expect(screen.getByText('Nenhuma requisição ainda.')).toBeInTheDocument()

    await usuario.click(screen.getByRole('button', { name: 'Pagar' }))

    expect(await screen.findByText('201 aprovado')).toBeInTheDocument()
    await waitFor(() => expect(listar).toHaveBeenCalledTimes(2))
  })

  it('um replay na linha do tempo vira o selo "reaproveitado" no pagamento certo do histórico', async () => {
    const pagamentoCompleto: Pagamento = {
      ...PAGAMENTO,
      pedido_id: 'PED-1001',
      valor_centavos: 15990,
      metodo: 'PIX',
      gateway_transacao_id: 'TX-1',
      motivo_recusa: null,
    }
    const pagarComReplay = vi.fn(async (_corpo: CorpoPagamento, opcoes?: OpcoesPagar): Promise<ResultadoEnvio> => {
      const resultado: ResultadoEnvio = { tipo: 'aprovado', pagamento: pagamentoCompleto, replay: true }
      opcoes?.aoAcontecer?.({ tipo: 'tentativa', numero: 1, chave: '3f2b9c1e-aaaa', resultado, simulado: false })
      return resultado
    })
    const { usuario } = renderizar(pagarComReplay, vi.fn(async () => [pagamentoCompleto]))

    await usuario.click(screen.getByRole('button', { name: 'Pagar' }))

    expect(await screen.findByText('↺ reaproveitado 1x (sem nova cobrança)')).toBeInTheDocument()
  })

  it('"Novo pedido" limpa a linha do tempo', async () => {
    const { usuario } = renderizar()
    await usuario.click(screen.getByRole('button', { name: 'Pagar' }))
    await screen.findByText('201 aprovado')

    await usuario.click(screen.getByRole('button', { name: 'Novo pedido' }))

    expect(screen.getByText('Nenhuma requisição ainda.')).toBeInTheDocument()
  })
})
