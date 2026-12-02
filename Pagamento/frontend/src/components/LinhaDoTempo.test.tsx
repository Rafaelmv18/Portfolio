import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Pagamento } from '../api/tipos'
import { LinhaDoTempo, type RegistroDoTempo } from './LinhaDoTempo'

const CHAVE = '3f2b9c1e-8a4d-4f6b-9c2e-1d5a7b8c9e0f'
const QUANDO = new Date(2026, 11, 1, 14, 2, 11)
const pagamento = {} as Pagamento

function registro(parcial: Partial<RegistroDoTempo> & Pick<RegistroDoTempo, 'evento'>): RegistroDoTempo {
  return { requisicao: null, horario: QUANDO, ...parcial }
}

const linhas = () => screen.getAllByRole('listitem')

describe('LinhaDoTempo', () => {
  it('sem eventos: avisa que ainda não houve requisição', () => {
    render(<LinhaDoTempo registros={[]} aoLimpar={vi.fn()} />)

    expect(screen.getByText('Nenhuma requisição ainda.')).toBeInTheDocument()
  })

  it('uma tentativa: hora, número, chave abreviada e o resultado com o status HTTP', () => {
    render(
      <LinhaDoTempo
        registros={[
          registro({
            evento: { tipo: 'tentativa', numero: 2, chave: CHAVE, resultado: { tipo: 'gateway_indisponivel', retryAfterSegundos: 5 }, simulado: false },
          }),
        ]}
        aoLimpar={vi.fn()}
      />,
    )

    const linha = linhas()[0]
    expect(linha).toHaveTextContent('14:02:11')
    expect(linha).toHaveTextContent('Tentativa 2')
    expect(linha).toHaveTextContent('3f2b9c1e…') // abreviada: dá para comparar "mesma chave" de relance
    expect(linha).not.toHaveTextContent(CHAVE)
    expect(linha).toHaveTextContent('503 gateway indisponível')
  })

  it.each([
    [{ tipo: 'aprovado', pagamento, replay: false }, '201 aprovado'],
    [{ tipo: 'recusado', pagamento, replay: false }, '402 recusado'],
    [{ tipo: 'dados_invalidos', campos: {} }, '422 dados inválidos'],
    [{ tipo: 'chave_reutilizada' }, '422 chave reutilizada'],
    [{ tipo: 'em_processamento', retryAfterSegundos: 2 }, '409 em processamento'],
    [{ tipo: 'falha_de_rede' }, 'sem resposta (rede)'],
    [{ tipo: 'erro_inesperado', status: 500, codigo: 'ERRO_INTERNO' }, '500 erro inesperado'],
  ] as const)('resultado %o → "%s"', (resultado, texto) => {
    render(
      <LinhaDoTempo
        registros={[registro({ evento: { tipo: 'tentativa', numero: 1, chave: CHAVE, resultado, simulado: false } })]}
        aoLimpar={vi.fn()}
      />,
    )

    expect(linhas()[0]).toHaveTextContent(texto)
  })

  it('selos: requisição do clique duplo, replay e resposta perdida (simulado)', () => {
    render(
      <LinhaDoTempo
        registros={[
          registro({
            requisicao: 'A',
            evento: { tipo: 'tentativa', numero: 1, chave: CHAVE, resultado: { tipo: 'falha_de_rede' }, simulado: true },
          }),
          registro({
            requisicao: 'B',
            evento: { tipo: 'tentativa', numero: 2, chave: CHAVE, resultado: { tipo: 'aprovado', pagamento, replay: true }, simulado: false },
          }),
        ]}
        aoLimpar={vi.fn()}
      />,
    )

    const [primeira, segunda] = linhas()
    expect(within(primeira).getByText('A')).toBeInTheDocument()
    expect(within(primeira).getByText('resposta perdida (simulado)')).toBeInTheDocument()
    expect(within(primeira).queryByText('replay')).not.toBeInTheDocument()

    expect(within(segunda).getByText('B')).toBeInTheDocument()
    expect(within(segunda).getByText('replay')).toBeInTheDocument()
  })

  it('a consulta de segurança aparece como "Consulta", sem status do POST', () => {
    render(
      <LinhaDoTempo
        registros={[
          registro({ evento: { tipo: 'consulta', chave: CHAVE, resultado: 'nao_encontrada' } }),
          registro({ evento: { tipo: 'consulta', chave: CHAVE, resultado: { tipo: 'aprovado', pagamento, replay: true } } }),
        ]}
        aoLimpar={vi.fn()}
      />,
    )

    expect(linhas()[0]).toHaveTextContent('Consulta')
    expect(linhas()[0]).toHaveTextContent('chave não encontrada')
    expect(linhas()[1]).toHaveTextContent('aprovado')
    expect(linhas()[1]).not.toHaveTextContent('201')
  })

  it('"Limpar" avisa quem guarda os eventos', async () => {
    const aoLimpar = vi.fn()
    render(
      <LinhaDoTempo
        registros={[registro({ evento: { tipo: 'consulta', chave: CHAVE, resultado: 'falhou' } })]}
        aoLimpar={aoLimpar}
      />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }))

    expect(aoLimpar).toHaveBeenCalledOnce()
  })
})
