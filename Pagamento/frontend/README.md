# Frontend: checkout com idempotência

Tela de checkout em React que usa a [API de pagamentos](../README.md) do jeito certo: cada tentativa
vai com uma `Idempotency-Key`, os retries reaproveitam a **mesma** chave e, na dúvida, o cliente
pergunta ao servidor o que aconteceu antes de desistir. Ao lado do checkout há um painel para
**provocar** os problemas (queda de rede, clique duplo, o "jeito errado") e ver, na linha do tempo e
no histórico do pedido, que nada é cobrado duas vezes.

## Funcionalidades

- **Checkout**: valor em reais, método (PIX, cartão, boleto) e um pedido gerado; botão travado
  durante o envio.
- **Retry automático e seguro**: até 4 tentativas com a **mesma** chave em falha de rede, `409` e
  `503`, respeitando o `Retry-After` ("tentando de novo em Xs").
- **Consulta antes de desistir**: esgotadas as tentativas, pergunta ao servidor o que aconteceu com a
  chave em vez de mostrar "falhou".
- **Pagar de novo não cobra**: depois de aprovado, clicar em Pagar com os mesmos dados recebe o
  replay. A chave sobrevive a um F5.
- **Mensagem para cada resultado**: aprovado (com aviso de replay), recusado com o motivo, erro por
  campo e "não conseguimos confirmar, pode tentar de novo".
- **Painel de simulações**: queda de rede, clique duplo e o "jeito errado" (chave nova a cada retry),
  além dos atalhos "forçar recusa" e "forçar timeout".
- **Linha do tempo**: cada tentativa e consulta, com hora, chave abreviada, status HTTP e selos
  (replay, simulado, A/B do clique duplo).
- **Histórico do pedido**: o que o backend gravou de verdade, com alerta "cobrado N vezes" e o selo
  "reaproveitado Nx".
- **Responsivo**: uma coluna no celular, duas a partir de telas médias.

## Pré-requisitos

- Docker Desktop (ou Docker Engine + Compose v2): o frontend sobe junto com o backend.
- Para rodar fora do Docker (opcional): Node 22 e o backend rodando em `http://localhost:8000`.

## Instalação e execução

Tudo sobe junto com o backend, na pasta `Pagamento/` (como clonar está no
[README principal](../README.md#instalação-e-execução)):

```bash
docker compose up -d --build
```

A tela fica em **http://localhost:5173**. Na primeira subida, o container roda `npm install` antes
de iniciar o Vite. Ele só sobe depois que o backend está saudável.

Fora do Docker, com o backend já rodando:

```bash
cd Pagamento/frontend
npm install
API_URL=http://localhost:8000 npm run dev
```

`API_URL` diz ao Vite para onde repassar as chamadas a `/api`. Sem ela, o padrão é
`http://backend:8000`, o nome do serviço dentro do Docker. Não há outras variáveis de ambiente.

O navegador só fala com o Vite, e o Vite repassa `/api` para o backend (proxy no `vite.config.ts`).
Por ser a mesma origem, não há CORS, e o JavaScript consegue ler os headers `Idempotent-Replayed` e
`Retry-After`.

### Rodando os testes

```bash
docker compose exec frontend npm test          # roda uma vez
docker compose exec frontend npm run test:watch # fica observando
docker compose exec frontend npm run build      # checagem de tipos + build
```

Os testes não precisam do backend: o `fetch`, o `sessionStorage`, o gerador de UUID e a espera entre
retries são injetáveis, então cada cenário é montado no próprio teste e roda sem esperar de verdade.

## Como usar

Preencha o valor, escolha o método e clique em **Pagar**. Para ver a idempotência funcionando, ligue
as simulações no painel ao lado e siga o roteiro abaixo.

### Roteiro da demonstração

Cada cenário começa com **Novo pedido**, para o histórico ficar limpo. O que olhar está na
**linha do tempo** (cada tentativa, com a chave abreviada) e no **histórico do pedido** (o que o
backend gravou de verdade).

| Cenário | Como fazer | O que aparece |
|---|---|---|
| Pagamento normal | clicar em **Pagar** | 1 tentativa, `201`, 1 pagamento aprovado |
| Pagar de novo | clicar em **Pagar** outra vez, sem mudar nada | a mesma chave, resposta **replay** ("nada foi cobrado de novo"); no histórico, o selo "↺ reaproveitado 1x" e ainda 1 pagamento |
| Timeout no gateway | **Forçar timeout** (valor termina em `03`) e **Pagar** | `503` → "tentando de novo em Xs" → `201` com a mesma chave: 1 pagamento |
| Recusa | **Forçar recusa** (valor termina em `02`) e **Pagar** | `402` com o motivo; a chave é descartada, então tentar de novo é uma tentativa nova |
| Queda de rede | ligar **Simular queda de rede** e **Pagar** | a 1ª resposta "se perde" (selo simulado), o retry vai com a mesma chave e recebe o **replay**: 1 pagamento |
| O jeito errado | ligar **queda de rede** + **chave nova a cada retry** e **Pagar** | o retry vai com outra chave, o servidor não reconhece a repetição e cobra de novo: o histórico mostra **"cobrado 2 vezes"** |
| Clique duplo | ligar **Simular clique duplo** e **Pagar** | duas requisições (A e B) com a mesma chave: uma recebe `201`, a outra `409`, espera e recebe o replay: 1 pagamento |

> O "jeito errado" deve ser combinado com a **queda de rede**, e não com o timeout: no `503` o
> backend não grava o pagamento, então a segunda chave "acertaria" por sorte e a cobrança dupla não
> apareceria no histórico.

## Como o cliente funciona

```
Pagar ─► obterChave ─► enviarPagamento ─► definitivo? ──sim──► mostra o resultado
              ▲                │
              │                └─ temporário (rede, 409, 503, 5xx)
              │                       │
              └── mesma chave ◄── espera (Retry-After ou 1s, 2s, 4s)
                                      │
                         4 tentativas esgotadas
                                      ▼
                      GET /api/requisicoes/{chave} ─► resultado guardado, ou o último erro
```

### Uma chave por tentativa (e não por pedido)

`chaveDaTentativa.ts` decide qual `Idempotency-Key` usar:

- **mesmo corpo** (`pedido_id`, valor e método) da tentativa guardada → **a mesma chave** (retry,
  F5 no meio do pagamento, clicar de novo depois de aprovado);
- **corpo diferente** ou nenhuma tentativa guardada → chave nova (`crypto.randomUUID()`).

A tentativa fica no `sessionStorage`: sobrevive a um F5, mas é por aba e some quando ela fecha.

| Resultado | O que acontece com a chave |
|---|---|
| aprovado (`201`) | **fica**: pagar de novo com os mesmos dados recebe o replay, sem cobrar |
| recusado (`402`) ou `422` | descartada: tentar de novo é uma decisão nova (outro cartão, dado corrigido) |
| temporário (rede, `409`, `503`, `5xx`) | fica: o retry precisa dela |

O `500` conta como temporário porque o backend **apaga** a chave em qualquer `5xx`: repetir com ela
é processado de novo, com segurança.

### Retry com a mesma chave

`pagar.ts` faz até **4 tentativas**. Ele respeita o `Retry-After` quando o servidor manda e, sem ele,
espera 1s, 2s, 4s (backoff exponencial). Um erro inesperado que não é `5xx` (ex.: `404`) não é
repetido.

A chave é fixada **no início de cada chamada** e não é relida do storage a cada retry. Isso corrige
um bug real do clique duplo: a chamada A terminava, apagava a chave do storage, e o retry da B saía
com uma chave nova, o que gerava duas cobranças. O storage serve só para o **próximo** clique e para
o F5.

### Consultar antes de desistir

Quando as tentativas acabam sem resposta definitiva, o cliente consulta
`GET /api/requisicoes/{chave}` em vez de dizer "falhou":

| Resposta da consulta | O que a tela mostra |
|---|---|
| `CONCLUIDO` / `FALHOU` | a resposta guardada, como replay (aprovado ou recusado) |
| `PROCESSANDO` | "não conseguimos confirmar… pode tentar de novo" |
| `404` ou a consulta falhou | o último resultado, **mantendo a chave**: o próximo clique vai com ela |

### Respostas tipadas

`enviarPagamento.ts` faz **uma** requisição e traduz o HTTP num `ResultadoEnvio`, uma união
discriminada por `tipo` (`aprovado`, `recusado`, `dados_invalidos`, `chave_reutilizada`,
`em_processamento`, `gateway_indisponivel`, `falha_de_rede`, `erro_inesperado`). Nenhuma outra parte
do frontend conhece status HTTP ou headers. Os `switch` sobre `tipo` são exaustivos: se aparecer um
caso novo, o TypeScript aponta cada lugar que não o trata.

### Dinheiro sem `float`

O valor é digitado em reais ("159,90" ou "1.234,56") e enviado em centavos (`15990`).
`utils/dinheiro.ts` faz a conta com os **dígitos**, sem passar por `float`, para "0,07" virar `7` e
não `7.000000000000001`. A validação fica só no backend: um texto inválido vira `422` e o erro
aparece embaixo do campo.

## Testes

Todo o frontend foi feito com TDD (Vitest + React Testing Library). Os testes de tela buscam os
elementos como o usuário os vê (papel e nome acessível) e não por classes CSS.

| Arquivo | O que garante |
|---|---|
| `api/enviarPagamento.test.ts` | a tradução de cada status (`201`, `402`, `409`, `422`, `503`, `5xx`), o replay pelo header, o `Retry-After`, falha de rede e resposta que não é JSON |
| `api/chaveDaTentativa.test.ts` | mesma chave para o mesmo corpo, nova para outro corpo, quando descartar, storage corrompido |
| `api/pagar.test.ts` | retry com a mesma chave, `Retry-After` e backoff, limite de tentativas, a consulta antes de desistir, as simulações e o clique duplo com duas chamadas simultâneas |
| `api/listarPagamentos.test.ts` | a leitura do histórico do pedido (`pedido_id` codificado na URL; erro ou rede caída → `null`) |
| `components/Checkout.test.tsx` | o formulário: botão travado durante o envio, "tentando de novo em Xs", cada mensagem de resultado, erros por campo, atalhos de recusa e timeout |
| `components/PainelDemo.test.tsx` | os interruptores das simulações |
| `components/LinhaDoTempo.test.tsx` | cada tentativa e consulta, com A/B, chave abreviada e selos |
| `components/HistoricoPedido.test.tsx` | a lista do backend, o alerta "cobrado N vezes" e o selo de replays |
| `utils/dinheiro.test.ts` | reais ↔ centavos sem erro de arredondamento, e a troca dos centavos dos atalhos |
| `App.test.tsx` | as peças ligadas: o interruptor chega ao pagamento, a tentativa aparece na linha do tempo, o histórico recarrega, o replay vira selo no pagamento certo, "Novo pedido" limpa tudo |

## Tecnologias

| Para quê | Tecnologia |
|---|---|
| Interface | React 19 + TypeScript |
| Build e servidor de desenvolvimento | Vite (com proxy `/api` → backend) |
| Estilo | Tailwind CSS v4 |
| Testes | Vitest + React Testing Library + jsdom (TDD) |
| Lint | oxlint |
| Ambiente | Docker (Node 22) |

## Estrutura

```
frontend/
├── src/
│   ├── api/
│   │   ├── tipos.ts                 # formatos da API e o ResultadoEnvio
│   │   ├── enviarPagamento.ts       # 1 POST → ResultadoEnvio
│   │   ├── chaveDaTentativa.ts      # qual Idempotency-Key usar
│   │   ├── pagar.ts                 # retries, espera e simulações
│   │   ├── consultarRequisicao.ts   # GET /api/requisicoes/{chave}
│   │   └── listarPagamentos.ts      # histórico do pedido
│   ├── components/
│   │   ├── Checkout.tsx             # formulário e resultado
│   │   ├── PainelDemo.tsx           # interruptores das simulações
│   │   ├── LinhaDoTempo.tsx         # cada tentativa, na ordem
│   │   └── HistoricoPedido.tsx      # o que o backend gravou
│   ├── demo/opcoesDemo.ts           # as simulações ligadas
│   ├── utils/dinheiro.ts            # reais ↔ centavos
│   ├── App.tsx                      # estado compartilhado entre os painéis
│   └── test/setup.ts                # configuração do Vitest
└── vite.config.ts                   # proxy /api → backend, Tailwind e Vitest
```
