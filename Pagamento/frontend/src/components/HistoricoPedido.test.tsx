import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Pagamento } from '../api/tipos'
import { HistoricoPedido } from './HistoricoPedido'

function pagamento(parcial: Partial<Pagamento>): Pagamento {
  return {
    id: '9d1c3a52-0000-4000-8000-000000000001',
    pedido_id: 'PED-1001',
    valor_centavos: 15990,
    metodo: 'PIX',
    status: 'APROVADO',
    gateway_transacao_id: 'TX-1',
    motivo_recusa: null,
    ...parcial,
  }
}

const listarQueDevolve = (pagamentos: Pagamento[] | null) => vi.fn(async () => pagamentos)

describe('HistoricoPedido', () => {
  it('carrega os pagamentos do pedido e mostra quantos são, com valor, método e status', async () => {
    const listar = listarQueDevolve([
      pagamento({ id: 'aaaaaaaa-1', status: 'RECUSADO', valor_centavos: 15902 }),
      pagamento({ id: 'bbbbbbbb-2', metodo: 'CARTAO' }),
    ])

    render(<HistoricoPedido pedidoId="PED-1001" versao={0} listar={listar} />)

    expect(await screen.findByText('2 pagamentos neste pedido')).toBeInTheDocument()
    expect(listar).toHaveBeenCalledWith('PED-1001')
    const [primeiro, segundo] = screen.getAllByRole('listitem')
    expect(primeiro).toHaveTextContent('R$ 159,02')
    expect(primeiro).toHaveTextContent('Recusado')
    expect(segundo).toHaveTextContent('Cartão')
    expect(segundo).toHaveTextContent('Aprovado')
  })

  it('pedido sem pagamentos', async () => {
    render(<HistoricoPedido pedidoId="PED-1001" versao={0} listar={listarQueDevolve([])} />)

    expect(await screen.findByText('Nenhum pagamento neste pedido.')).toBeInTheDocument()
  })

  it('recarrega quando um pagamento termina (a versão muda)', async () => {
    const listar = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([pagamento({})])
    const { rerender } = render(<HistoricoPedido pedidoId="PED-1001" versao={0} listar={listar} />)
    await screen.findByText('Nenhum pagamento neste pedido.')

    rerender(<HistoricoPedido pedidoId="PED-1001" versao={1} listar={listar} />)

    expect(await screen.findByText('1 pagamento neste pedido')).toBeInTheDocument()
    expect(listar).toHaveBeenCalledTimes(2)
  })

  it('mais de um pagamento APROVADO no mesmo pedido: alerta de cobrança repetida', async () => {
    const listar = listarQueDevolve([
      pagamento({ id: 'aaaaaaaa-1' }),
      pagamento({ id: 'bbbbbbbb-2' }),
      pagamento({ id: 'cccccccc-3', status: 'RECUSADO' }),
    ])

    render(<HistoricoPedido pedidoId="PED-1001" versao={0} listar={listar} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Este pedido foi cobrado 2 vezes')
  })

  it('um aprovado só: sem alerta', async () => {
    render(<HistoricoPedido pedidoId="PED-1001" versao={0} listar={listarQueDevolve([pagamento({})])} />)

    await screen.findByText('1 pagamento neste pedido')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('selo de replay: quantas vezes o pagamento foi devolvido de novo, sem nova cobrança', async () => {
    const listar = listarQueDevolve([pagamento({ id: 'aaaaaaaa-1' }), pagamento({ id: 'bbbbbbbb-2' })])

    render(<HistoricoPedido pedidoId="PED-1001" versao={0} listar={listar} replays={{ 'bbbbbbbb-2': 2 }} />)

    await screen.findByText('2 pagamentos neste pedido')
    const [primeiro, segundo] = screen.getAllByRole('listitem')
    expect(primeiro).not.toHaveTextContent('reaproveitado')
    expect(segundo).toHaveTextContent('↺ reaproveitado 2x (sem nova cobrança)')
  })

  it('falha ao carregar', async () => {
    render(<HistoricoPedido pedidoId="PED-1001" versao={0} listar={listarQueDevolve(null)} />)

    expect(await screen.findByText('Não foi possível carregar o histórico.')).toBeInTheDocument()
  })
})
