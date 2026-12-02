import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { OPCOES_DEMO_DESLIGADAS } from '../demo/opcoesDemo'
import { PainelDemo } from './PainelDemo'

describe('PainelDemo', () => {
  it('começa com tudo desligado', () => {
    render(<PainelDemo opcoes={OPCOES_DEMO_DESLIGADAS} aoMudar={vi.fn()} />)

    for (const nome of ['Simular queda de rede', 'Jeito errado: chave nova a cada retry', 'Simular clique duplo']) {
      expect(screen.getByRole('switch', { name: nome })).not.toBeChecked()
    }
  })

  it.each([
    ['Simular queda de rede', 'perderResposta'],
    ['Jeito errado: chave nova a cada retry', 'chaveNovaACadaRetry'],
    ['Simular clique duplo', 'cliqueDuplo'],
  ] as const)('"%s" liga e desliga a opção %s', async (nome, opcao) => {
    const aoMudar = vi.fn()
    const { rerender } = render(<PainelDemo opcoes={OPCOES_DEMO_DESLIGADAS} aoMudar={aoMudar} />)

    await userEvent.click(screen.getByRole('switch', { name: nome }))
    expect(aoMudar).toHaveBeenLastCalledWith({ ...OPCOES_DEMO_DESLIGADAS, [opcao]: true })

    // O App guarda o estado e devolve ligado; clicar de novo desliga.
    rerender(<PainelDemo opcoes={{ ...OPCOES_DEMO_DESLIGADAS, [opcao]: true }} aoMudar={aoMudar} />)
    expect(screen.getByRole('switch', { name: nome })).toBeChecked()

    await userEvent.click(screen.getByRole('switch', { name: nome }))
    expect(aoMudar).toHaveBeenLastCalledWith(OPCOES_DEMO_DESLIGADAS)
  })
})
