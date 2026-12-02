import { render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OpcoesPagar, pagar as pagarDeVerdade } from '../api/pagar'
import type { CorpoPagamento, Pagamento, ResultadoEnvio } from '../api/tipos'
import { Checkout } from './Checkout'

const PAGAMENTO: Pagamento = {
  id: '9d1c3a52-0000-4000-8000-000000000001',
  pedido_id: 'PED-1001',
  valor_centavos: 15990,
  metodo: 'PIX',
  status: 'APROVADO',
  gateway_transacao_id: 'TX-7KQ2M9XA1B3C',
  motivo_recusa: null,
}

/**
 * Um `pagar` falso controlado pelo teste: guarda o corpo e as opções recebidas e só termina
 * quando o teste chamar `responder(...)`. Assim dá para olhar a tela NO MEIO do pagamento.
 */
function pagarControlado() {
  let responder!: (r: ResultadoEnvio) => void
  const chamadas: Array<{ corpo: CorpoPagamento; opcoes?: OpcoesPagar }> = []
  const pagar = vi.fn((corpo: CorpoPagamento, opcoes?: OpcoesPagar) => {
    chamadas.push({ corpo, opcoes })
    return new Promise<ResultadoEnvio>((resolve) => {
      responder = resolve
    })
  })
  return { pagar, chamadas, responder: (r: ResultadoEnvio) => responder(r) }
}

/** Um `pagar` falso que já responde na hora. */
const pagarQueResponde = (resultado: ResultadoEnvio) => vi.fn(async () => resultado)

function renderizar(pagar: typeof pagarDeVerdade, extras: Partial<ComponentProps<typeof Checkout>> = {}) {
  render(<Checkout pagar={pagar} pedidoId="PED-1001" aoNovoPedido={vi.fn()} {...extras} />)
  return userEvent.setup()
}

const botaoPagar = () => screen.getByRole('button', { name: /pagar|processando/i })
const campoValor = () => screen.getByLabelText('Valor (R$)')

describe('Checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('envia o corpo certo: pedido gerado, valor convertido para centavos e método escolhido', async () => {
    const { pagar, chamadas } = pagarControlado()
    const usuario = renderizar(pagar)

    await usuario.clear(campoValor())
    await usuario.type(campoValor(), '159,90')
    await usuario.selectOptions(screen.getByLabelText('Método'), 'CARTAO')
    await usuario.click(botaoPagar())

    expect(chamadas[0].corpo).toEqual({ pedido_id: 'PED-1001', valor_centavos: 15990, metodo: 'CARTAO' })
  })

  it('o botão fica desabilitado durante o pagamento e volta ao normal no fim', async () => {
    const { pagar, responder } = pagarControlado()
    const usuario = renderizar(pagar)

    await usuario.click(botaoPagar())

    expect(botaoPagar()).toBeDisabled()
    expect(botaoPagar()).toHaveTextContent('Processando…')

    responder({ tipo: 'recusado', pagamento: { ...PAGAMENTO, status: 'RECUSADO', motivo_recusa: 'saldo insuficiente' }, replay: false })

    expect(await screen.findByText('Pagamento recusado: saldo insuficiente')).toBeInTheDocument()
    expect(botaoPagar()).toBeEnabled()
    expect(botaoPagar()).toHaveTextContent('Pagar')
  })

  it('durante a espera do retry, avisa quando e qual tentativa vem', async () => {
    const { pagar, chamadas } = pagarControlado()
    const usuario = renderizar(pagar)
    await usuario.click(botaoPagar())

    // O pagar avisa que vai esperar 5s antes da 2ª tentativa.
    chamadas[0].opcoes?.aoEsperar?.(5, 2)

    expect(await screen.findByText('Tentando de novo em 5s (tentativa 2 de 4)…')).toBeInTheDocument()
  })

  // ---------- cada resultado tem a sua mensagem ----------

  it('aprovado: mostra o pagamento e a transação', async () => {
    const usuario = renderizar(pagarQueResponde({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: false }))

    await usuario.click(botaoPagar())

    expect(await screen.findByText('Pagamento aprovado')).toBeInTheDocument()
    expect(screen.getByText(PAGAMENTO.id)).toBeInTheDocument()
    expect(screen.getByText('TX-7KQ2M9XA1B3C')).toBeInTheDocument()
    expect(screen.queryByText(/resposta recuperada/i)).not.toBeInTheDocument()
  })

  it('aprovado com replay: avisa que a resposta veio de uma tentativa anterior', async () => {
    const usuario = renderizar(pagarQueResponde({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: true }))

    await usuario.click(botaoPagar())

    expect(await screen.findByText(/resposta recuperada de uma tentativa anterior/i)).toBeInTheDocument()
  })

  it('recusado: mostra o motivo', async () => {
    const recusado = { ...PAGAMENTO, status: 'RECUSADO' as const, motivo_recusa: 'saldo insuficiente' }
    const usuario = renderizar(pagarQueResponde({ tipo: 'recusado', pagamento: recusado, replay: false }))

    await usuario.click(botaoPagar())

    expect(await screen.findByText('Pagamento recusado: saldo insuficiente')).toBeInTheDocument()
  })

  it('dados inválidos: a mensagem aparece junto do campo certo', async () => {
    const usuario = renderizar(
      pagarQueResponde({ tipo: 'dados_invalidos', campos: { valor_centavos: ['O valor deve ser no mínimo 1.'] } }),
    )

    await usuario.click(botaoPagar())

    expect(await screen.findByText('Verifique os dados destacados.')).toBeInTheDocument()
    expect(campoValor()).toHaveAccessibleDescription('O valor deve ser no mínimo 1.')
    expect(campoValor()).toHaveAttribute('aria-invalid', 'true')
  })

  it.each<ResultadoEnvio>([
    { tipo: 'falha_de_rede' },
    { tipo: 'em_processamento', retryAfterSegundos: null },
    { tipo: 'gateway_indisponivel', retryAfterSegundos: 5 },
  ])('sem confirmação ($tipo): pode tentar de novo, sem cobrança dupla', async (resultado) => {
    const usuario = renderizar(pagarQueResponde(resultado))

    await usuario.click(botaoPagar())

    expect(
      await screen.findByText('Não conseguimos confirmar o pagamento. Pode tentar de novo: ele não será cobrado duas vezes.'),
    ).toBeInTheDocument()
  })

  it('chave reutilizada: aviso genérico', async () => {
    const usuario = renderizar(pagarQueResponde({ tipo: 'chave_reutilizada' }))

    await usuario.click(botaoPagar())

    expect(await screen.findByText('Esta tentativa não pôde ser processada. Tente de novo.')).toBeInTheDocument()
  })

  it('erro inesperado: aviso genérico', async () => {
    const usuario = renderizar(pagarQueResponde({ tipo: 'erro_inesperado', status: 500, codigo: 'ERRO_INTERNO' }))

    await usuario.click(botaoPagar())

    expect(await screen.findByText('Algo deu errado do nosso lado. Tente de novo em instantes.')).toBeInTheDocument()
  })

  // ---------- atalhos da demonstração ----------

  it('"Forçar recusa" e "Forçar timeout" trocam só os centavos do valor', async () => {
    const usuario = renderizar(pagarControlado().pagar)
    await usuario.clear(campoValor())
    await usuario.type(campoValor(), '159,90')

    await usuario.click(screen.getByRole('button', { name: 'Forçar recusa' }))
    expect(campoValor()).toHaveValue('159,02')

    await usuario.click(screen.getByRole('button', { name: 'Forçar timeout' }))
    expect(campoValor()).toHaveValue('159,03')
  })

  // ---------- pagar de novo ----------

  it('depois de aprovado, dá para clicar de novo (quem impede a cobrança é a mesma chave → replay)', async () => {
    const pagar = vi
      .fn()
      .mockResolvedValueOnce({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: false })
      .mockResolvedValueOnce({ tipo: 'aprovado', pagamento: PAGAMENTO, replay: true })
    const usuario = renderizar(pagar)

    await usuario.click(botaoPagar())
    await screen.findByText('Pagamento aprovado')
    expect(botaoPagar()).toBeEnabled()

    await usuario.click(botaoPagar())

    expect(await screen.findByText(/resposta recuperada de uma tentativa anterior/i)).toBeInTheDocument()
    expect(pagar).toHaveBeenCalledTimes(2)
  })

  it('mostra o pedido recebido e avisa quando a pessoa pede um novo', async () => {
    const aoNovoPedido = vi.fn()
    const usuario = renderizar(pagarControlado().pagar, { aoNovoPedido })
    expect(screen.getByText('PED-1001')).toBeInTheDocument()

    await usuario.click(screen.getByRole('button', { name: 'Novo pedido' }))

    expect(aoNovoPedido).toHaveBeenCalledOnce()
  })

  // ---------- opções da demonstração ----------

  it('repassa ao pagar as simulações ligadas no painel', async () => {
    const { pagar, chamadas } = pagarControlado()
    const usuario = renderizar(pagar, {
      opcoesDemo: { perderResposta: true, chaveNovaACadaRetry: true, cliqueDuplo: false },
    })

    await usuario.click(botaoPagar())

    expect(chamadas[0].opcoes).toMatchObject({ perderResposta: true, chaveNovaACadaRetry: true })
  })

  it('clique duplo: um clique dispara DUAS chamadas ao mesmo tempo, com o mesmo corpo', async () => {
    const { pagar, chamadas } = pagarControlado()
    const usuario = renderizar(pagar, {
      opcoesDemo: { perderResposta: false, chaveNovaACadaRetry: false, cliqueDuplo: true },
    })

    await usuario.click(botaoPagar())

    // As duas saíram antes de qualquer resposta (o pagar controlado ainda não respondeu).
    expect(pagar).toHaveBeenCalledTimes(2)
    expect(chamadas[0].corpo).toEqual(chamadas[1].corpo)
  })

  it('repassa os eventos do pagar, marcando de qual requisição vieram no clique duplo', async () => {
    const { pagar, chamadas } = pagarControlado()
    const aoAcontecer = vi.fn()
    const usuario = renderizar(pagar, {
      opcoesDemo: { perderResposta: false, chaveNovaACadaRetry: false, cliqueDuplo: true },
      aoAcontecer,
    })
    await usuario.click(botaoPagar())

    const evento = { tipo: 'tentativa', numero: 1, chave: 'k', resultado: { tipo: 'falha_de_rede' }, simulado: false } as const
    chamadas[0].opcoes?.aoAcontecer?.(evento)
    chamadas[1].opcoes?.aoAcontecer?.(evento)

    expect(aoAcontecer.mock.calls).toEqual([
      [evento, 'A'],
      [evento, 'B'],
    ])
  })

  it('sem clique duplo, os eventos vêm sem marca de requisição', async () => {
    const { pagar, chamadas } = pagarControlado()
    const aoAcontecer = vi.fn()
    const usuario = renderizar(pagar, { aoAcontecer })
    await usuario.click(botaoPagar())

    const evento = { tipo: 'tentativa', numero: 1, chave: 'k', resultado: { tipo: 'falha_de_rede' }, simulado: false } as const
    chamadas[0].opcoes?.aoAcontecer?.(evento)

    expect(aoAcontecer).toHaveBeenCalledWith(evento, null)
  })
})
