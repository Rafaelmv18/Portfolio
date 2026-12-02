/** As simulações que a pessoa liga no painel para ver a idempotência funcionando. */
export interface OpcoesDemo {
  /** A 1ª resposta é descartada, como se a rede caísse na volta (o servidor já processou). */
  perderResposta: boolean
  /** O JEITO ERRADO: cada retry vai com uma chave nova. */
  chaveNovaACadaRetry: boolean
  /** Um clique dispara duas chamadas ao mesmo tempo, com a mesma chave. */
  cliqueDuplo: boolean
}

export const OPCOES_DEMO_DESLIGADAS: OpcoesDemo = {
  perderResposta: false,
  chaveNovaACadaRetry: false,
  cliqueDuplo: false,
}
