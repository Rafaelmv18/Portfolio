# Pagamentos com Idempotência

[![Testes](https://github.com/Rafaelmv18/Portfolio/actions/workflows/pagamento-testes.yml/badge.svg)](https://github.com/Rafaelmv18/Portfolio/actions/workflows/pagamento-testes.yml)

API de pagamentos que garante que **um mesmo pagamento nunca seja cobrado duas vezes**, mesmo com
clique duplo no botão "Pagar", retry automático, queda de internet ou timeout do gateway.

**O problema:** o cliente clica em "Pagar", a requisição chega ao servidor e o cartão é cobrado, mas
a resposta se perde no caminho (a internet caiu, por exemplo). O cliente não sabe se deu certo e tenta
de novo. Sem nenhum cuidado, o servidor cobra **duas vezes**.

**A solução:** cada tentativa de pagamento vai com uma chave única no header `Idempotency-Key`. Ao
receber uma chave repetida, o servidor devolve o resultado guardado em vez de cobrar de novo.

## Funcionalidades

<!-- GIF da demonstração -->

- **Nunca cobra duas vezes**: repetir uma tentativa com a mesma chave devolve a resposta guardada,
  idêntica, com o header `Idempotent-Replayed: true`.
- **Clique duplo seguro**: duas requisições simultâneas com a mesma chave → uma processa, a outra
  recebe `409 EM_PROCESSAMENTO` e o `Retry-After`.
- **Retry seguro no timeout do gateway**: a chave é liberada e o retry chama o gateway de novo com a
  mesma chave; o gateway também é idempotente e não cobra outra vez.
- **Proteção contra uso indevido**: a mesma chave com outro valor → `422 CHAVE_REUTILIZADA`.
- **Recuperação de falhas**: uma chave travada (o servidor caiu no meio) é retomada depois de 5 min.
- **Consulta sem reenviar**: `GET /api/requisicoes/{chave}` diz o que aconteceu com uma tentativa.
- **Limpeza automática**: as chaves expiram em 24h e são apagadas de hora em hora; o pagamento
  continua protegido por mais duas camadas.
- **Tela de demonstração**: checkout em React com retry automático e um painel para simular queda de
  rede, clique duplo e o "jeito errado", vendo cada tentativa numa linha do tempo e o que foi
  gravado no histórico do pedido.
- **Testado de verdade**: TDD no backend e no frontend, teste de concorrência com 10 processos em
  paralelo e GitHub Actions a cada push.

## Pré-requisitos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (ou Docker Engine + Docker
  Compose v2), instalado e rodando.
- Git, para clonar o repositório.
- Portas livres: `8000` (API), `5173` (tela) e `5434` (PostgreSQL).

Não é preciso ter PHP, Composer, Node nem PostgreSQL instalados na máquina: tudo roda dentro dos
containers (PHP 8.4, Node 22 e PostgreSQL 17).

## Instalação e execução

### 1. Clonar o repositório

```bash
git clone https://github.com/Rafaelmv18/Portfolio.git
cd Portfolio/Pagamento
```

### 2. Variáveis de ambiente

Não é preciso configurar nada: na primeira subida, o container do backend cria o `backend/.env` a
partir do `backend/.env.example` e gera a `APP_KEY`. As variáveis que importam para o projeto:

| Variável | Valor padrão | Para quê |
|---|---|---|
| `DB_HOST` / `DB_PORT` | `db` / `5432` | o PostgreSQL, pelo nome do serviço na rede do Docker |
| `DB_DATABASE` / `DB_USERNAME` / `DB_PASSWORD` | `pagamentos` / `app` / `app` | o banco principal (credenciais só de desenvolvimento) |
| `APP_KEY` | gerada sozinha | chave de criptografia do Laravel |
| `APP_DEBUG` | `true` | mesmo ligado, a API nunca mostra detalhes da exceção (ver [Formato dos erros](#formato-dos-erros)) |
| `PHP_CLI_SERVER_WORKERS` | `4` (no `docker-compose.yml`) | quantas requisições a API atende em paralelo |
| `API_URL` (frontend, opcional) | `http://backend:8000` | para onde o Vite repassa as chamadas a `/api`; só é preciso ao rodar o Vite fora do Docker (`API_URL=http://localhost:8000`) |

Mudou o `.env`? Reinicie o backend: `docker compose restart backend`.

### 3. Subir o projeto

```bash
docker compose up -d --build
```

Na primeira execução, o backend instala as dependências (`composer install`), cria o `.env`, gera a
`APP_KEY` e roda as migrations; o frontend roda `npm install`. Pode levar alguns minutos. Para
acompanhar:

```bash
docker compose logs -f backend
```

Quando aparecer `Server running on [http://0.0.0.0:8000]`, está tudo pronto:

| O quê | Onde |
|---|---|
| Tela de demonstração | **http://localhost:5173** |
| API | **http://localhost:8000/api** |
| PostgreSQL | `localhost:5434` (ver [Acessando o banco](#acessando-o-banco-pgadmin-dbeaver-etc)) |

### 4. Parar o projeto

```bash
docker compose down        # para os containers (mantém os dados)
docker compose down -v     # para e apaga o banco (começa do zero)
```

## Como usar

### Pela tela

Em **http://localhost:5173**, preencha o valor, escolha o método e clique em **Pagar**. No painel
**Simulações**, ligue a queda de rede, o clique duplo ou o "jeito errado" e acompanhe cada tentativa
na linha do tempo e o que o backend gravou no histórico do pedido. O passo a passo de cada cenário
está no [roteiro da demonstração](frontend/README.md#roteiro-da-demonstração).

### Pela API

Base: `http://localhost:8000/api`

#### `POST /api/pagamentos`

Cria um pagamento. Exige o header `Idempotency-Key` com um UUID.

```bash
curl -X POST http://localhost:8000/api/pagamentos \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: 3f2b9c1e-8a4d-4f6b-9c2e-1d5a7b8c9e0f" \
  -d '{"pedido_id": "PED-1001", "valor_centavos": 15990, "metodo": "PIX"}'
```

Rode o mesmo comando de novo: a resposta é a mesma, com `Idempotent-Replayed: true`, e nada é
cobrado. Troque o valor mantendo a chave: `422 CHAVE_REUTILIZADA`.

| Campo | Regra |
|---|---|
| `pedido_id` | obrigatório, texto, até 50 caracteres |
| `valor_centavos` | obrigatório, inteiro, no mínimo `1` (dinheiro sempre em centavos) |
| `metodo` | obrigatório: `PIX`, `CARTAO` ou `BOLETO` |

Resposta `201`:

```json
{
  "id": "9d1c3a52-...",
  "pedido_id": "PED-1001",
  "valor_centavos": 15990,
  "metodo": "PIX",
  "status": "APROVADO",
  "gateway_transacao_id": "TX-7KQ2M9XA1B3C",
  "motivo_recusa": null
}
```

| Status | `codigo` | Quando |
|---|---|---|
| `201` | — | pagamento aprovado |
| `400` | `CHAVE_AUSENTE` / `CHAVE_INVALIDA` | sem `Idempotency-Key`, ou ela não é um UUID |
| `402` | `PAGAMENTO_RECUSADO` | o gateway recusou; o pagamento vem em `pagamento` |
| `409` | `EM_PROCESSAMENTO` | a mesma chave ainda está sendo processada (`Retry-After`) |
| `422` | `CHAVE_REUTILIZADA` | mesma chave com um corpo diferente |
| `422` | `DADOS_INVALIDOS` | o corpo não passou na validação; detalhes em `campos` |
| `503` | `GATEWAY_INDISPONIVEL` | o gateway não respondeu; tente de novo com a mesma chave (`Retry-After`) |

#### `GET /api/pagamentos/{id}`

Um pagamento, no mesmo formato da resposta do `POST`. `404` se não existir.

#### `GET /api/pagamentos?pedido_id=PED-1001`

Todos os pagamentos do pedido, inclusive os recusados (é o histórico de tentativas), do mais antigo
para o mais novo. Sem resultados → `200` com `[]`. Sem `pedido_id` → `422 DADOS_INVALIDOS`.

#### `GET /api/requisicoes/{chave}`

O estado de uma operação pela sua chave, **sem reenviá-la**. Útil quando o cliente perdeu a resposta
ou recebeu `409`.

```json
{
  "chave": "3f2b9c1e-8a4d-4f6b-9c2e-1d5a7b8c9e0f",
  "status": "CONCLUIDO",
  "resposta_http": 201,
  "resposta": { "id": "9d1c3a52-...", "status": "APROVADO", "...": "..." }
}
```

- Responde `200` sempre que a chave existe, **mesmo se o pagamento falhou**: o resultado do pagamento
  vem dentro, em `resposta_http` e `resposta`.
- Em `PROCESSANDO`, `resposta_http` e `resposta` vêm `null`.
- `404` significa que a chave nunca chegou ou foi liberada por um erro temporário: é seguro reenviar
  o pagamento com ela.

As rotas `GET` não usam `Idempotency-Key`: ler não altera nada, então já são idempotentes por natureza.

#### Formato dos erros

Todos os erros da API seguem o mesmo formato: um `codigo` estável (que o frontend usa para decidir o
que fazer) e uma mensagem neutra. Detalhes internos ficam só no log.

```json
{ "codigo": "DADOS_INVALIDOS", "erro": "Dados inválidos.", "campos": { "valor_centavos": ["..."] } }
```

Além dos códigos de cada rota, qualquer outro erro também sai nesse formato:

| Status | `codigo` | Observação |
|---|---|---|
| `404` | `NAO_ENCONTRADO` | rota ou registro inexistente |
| `405` | `METODO_NAO_PERMITIDO` | sem o header `Allow`, para não revelar os métodos aceitos |
| `429` | `MUITAS_REQUISICOES` | mantém o `Retry-After` |
| outro `4xx` | `REQUISICAO_INVALIDA` | mesmo status original |
| `500` | `ERRO_INTERNO` | nunca mostra a mensagem da exceção nem o stack trace, **mesmo com `APP_DEBUG` ligado**; a exceção completa vai para o log |

### Valores de teste (gateway simulado)

Não há gateway real: o `GatewayFake` decide o resultado pelo **final do valor em centavos**, como os
"cartões de teste" de gateways de verdade. Na tela, os atalhos **Forçar recusa** e **Forçar timeout**
trocam os centavos por você.

| Final do valor | Resultado |
|---|---|
| `...02` (ex.: `15902`) | recusado (`saldo insuficiente`) → `402` |
| `...03` (ex.: `15903`) | cobra, mas a resposta "se perde" → `503`; o retry com a mesma chave aprova |
| qualquer outro | aprovado → `201` |

Como um gateway real, ele é idempotente pela chave: a mesma chave nunca é cobrada duas vezes.
O resto do sistema depende só da interface `GatewayPagamento`, então trocar por um gateway real é
mudar uma linha no `AppServiceProvider`.

### Limpeza manual das chaves expiradas

A limpeza roda sozinha de hora em hora. Para rodar na mão:

```bash
docker compose exec backend php artisan idempotencia:limpar-expiradas
```

## Testes

```bash
docker compose exec backend php artisan test     # backend
docker compose exec frontend npm test            # frontend
```

Outras formas úteis no backend:

```bash
# só um arquivo
docker compose exec backend php artisan test tests/Feature/Pagamentos/CriarPagamentoTest.php

# só os testes cujo nome contém um trecho
docker compose exec backend php artisan test --filter=timeout
```

Os testes usam um banco separado (`pagamentos_test`), recriado a cada execução, então nunca apagam os
dados do banco principal. Os testes do frontend estão descritos no
[README do frontend](frontend/README.md#testes).

Todo o backend foi construído com TDD: cada comportamento começou por um teste que falha.
Os testes conferem não só o status HTTP, mas o **efeito colateral**: quantas vezes o gateway foi
chamado, quantas cobranças fez, quantas linhas existem em `pagamentos` e o estado da chave.

| Arquivo | O que garante |
|---|---|
| `Api/ErrosApiTest` | o formato genérico de erros: `405`, `429`, outros `4xx` e `500` sem vazar detalhes (mas registrado no log) |
| `Banco/EstruturaBancoTest` | as regras do banco (PK, UNIQUE, CHECK, índice em `expira_em`), exigindo o código de erro certo do PostgreSQL, e que apagar uma chave não apaga o pagamento |
| `Comandos/LimparChavesExpiradasTest` | a limpeza apaga só as chaves vencidas e mantém o pagamento que elas criaram |
| `Comandos/AgendamentoTest` | a limpeza está agendada de hora em hora, sem sobreposição |
| `Models/ModelsTest` | o mapeamento dos models: chave primária, UUID, conversão de campos e relacionamentos |
| `Gateway/GatewayFakeTest` | o gateway simulado: aprova, recusa, timeout e nunca cobra a mesma chave duas vezes |
| `Pagamentos/CriarPagamentoTest` | o `POST` de ponta a ponta: todos os códigos de resposta, replay, timeout, validação, chave em processamento, chave travada e chave já apagada pela limpeza |
| `Pagamentos/ConcorrenciaPagamentoTest` | 10 processos em paralelo com a mesma chave: o gateway é chamado **uma vez só** |
| `Pagamentos/ConsultarPagamentoTest` | as leituras de pagamento, e que os `GET` não exigem chave nem gravam nada |
| `Requisicoes/ConsultarRequisicaoTest` | a consulta pela chave em cada estado |

Cenários que dependem de tempo (como a chave travada há mais de 5 minutos) não esperam de verdade:
o teste adianta o relógio da aplicação com `$this->travel(6)->minutes()`.

### O teste de concorrência

Os outros testes mandam uma requisição depois da outra. O `ConcorrenciaPagamentoTest` cria **10
processos de verdade** (`pcntl_fork`), cada um com a sua conexão com o banco, e solta todos no mesmo
instante com a mesma chave. O gateway de teste demora 300 ms (para as requisições se cruzarem) e
anota cada chamada num arquivo, já que os processos não compartilham memória.

O teste exige **uma** chamada ao gateway, **um** `201` e os demais `409`, e exige também **ao menos
um `409`**: é a prova de que as requisições disputaram a chave de verdade. Para confirmar que ele
pega o problema, a gravação atômica foi trocada por um "consulta e depois grava": o gateway passou
a ser chamado **10 vezes**.

### Integração contínua

A cada push e a cada pull request que mexe em `Pagamento/`, o GitHub Actions
([`.github/workflows/pagamento-testes.yml`](../.github/workflows/pagamento-testes.yml)) roda dois jobs
em paralelo, com as mesmas versões do ambiente Docker:

- **backend**: PHP 8.4 e PostgreSQL 17, suíte do PHPUnit;
- **frontend**: Node 22, checagem de tipos e build (`npm run build`) e os testes do Vitest.

O resultado aparece no selo do topo deste README e em cada commit e PR.

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Backend | PHP 8.4 + Laravel |
| Frontend | React + TypeScript + Vite + Tailwind CSS |
| Banco | PostgreSQL 17 |
| Testes | PHPUnit no backend, Vitest + React Testing Library no frontend (TDD) |
| Ambiente | Docker + Docker Compose |
| CI | GitHub Actions |

## Detalhes técnicos

### Como a idempotência funciona

Toda tentativa de pagamento é enviada com uma **chave única (UUID)** no header `Idempotency-Key`.
A mesma tentativa, se repetida, usa a **mesma** chave. O servidor registra cada chave na tabela
`requisicoes_idempotentes`, em que a chave é a **chave primária**.

```
[Cliente] ──POST + Idempotency-Key──► [Servidor] ──mesma chave──► [Gateway (simulado)]
    ▲                                     │
    └──────── resposta (igual sempre) ────┴──► [PostgreSQL]
```

#### 1. Registrar a chave (sem race condition)

O middleware `GarantirIdempotencia` tenta gravar a chave como `PROCESSANDO` com
`INSERT ... ON CONFLICT DO NOTHING`. Verificar e gravar acontecem numa operação só, então duas
requisições com a mesma chave nunca conseguem as duas inserir.

- **Inseriu** (chave nova) → a requisição segue para o processamento.
- **Não inseriu** (a chave já existia) → é uma repetição (passo 3).

#### 2. Processar e guardar o resultado

O servidor valida o corpo, chama o gateway **repassando a mesma chave** e grava o pagamento. Na volta,
o middleware decide o que fazer com a chave conforme a resposta:

| Resposta | Significado | O que acontece com a chave |
|---|---|---|
| `2xx` | deu certo | `CONCLUIDO`, com a resposta inteira guardada |
| `4xx` | erro **definitivo** (ex.: cartão recusado, corpo inválido) | `FALHOU`, com a resposta guardada: repetir daria o mesmo resultado |
| `5xx` | erro **temporário** (ex.: timeout no gateway, falha inesperada) | **apagada**: o cliente pode tentar de novo com a mesma chave |

#### 3. Responder a uma repetição

| Situação da chave | Resposta |
|---|---|
| corpo diferente do original | `422 CHAVE_REUTILIZADA`: a chave não pode ser usada para outro pagamento |
| `CONCLUIDO` ou `FALHOU` | a **mesma resposta** guardada, idêntica, com o header `Idempotent-Replayed: true` |
| `PROCESSANDO` há menos de 5 min | `409 EM_PROCESSAMENTO` + `Retry-After`: a primeira ainda está rodando |
| `PROCESSANDO` há mais de 5 min | a chave está **travada** (o servidor caiu no meio): é retomada e processada de novo |

O corpo é comparado pelo seu SHA-256 (`hash_corpo`), uma "impressão digital" do JSON.

A retomada de uma chave travada usa um `UPDATE` condicional (só altera se ainda estiver `PROCESSANDO`
e antiga). Se dois retries chegarem juntos, só um consegue assumir a chave; o outro recebe `409`.

Também é `409` no caso raro em que a chave existia no momento do `INSERT`, mas foi liberada por um
`5xx` da outra requisição antes de ser lida: a chave está livre e o retry é processado normalmente.

#### Duas camadas de idempotência

No timeout, não dá para saber se o gateway cobrou ou não. Por isso a chave é liberada e o retry
chama o gateway de novo **com a mesma chave**. O gateway também é idempotente pela chave: ele
reconhece a cobrança já feita e devolve o mesmo resultado, sem cobrar outra vez.

```
1ª tentativa
  Cliente ──chave X──▶ Servidor ──chave X──▶ Gateway   (cobra e guarda o resultado da chave X)
                                ◀── ✗ ────            (a resposta se perde: timeout)
  Cliente ◀── 503 ─── Servidor                         (apaga a chave X)

2ª tentativa (mesma chave)
  Cliente ──chave X──▶ Servidor ──chave X──▶ Gateway   ("já cobrei a X": mesmo resultado)
                                ◀── aprovado ─
  Cliente ◀── 201 ─── Servidor                         (grava a chave X como CONCLUIDO)
```

Resultado: o gateway foi chamado **2 vezes** e cobrou **1 vez**.

Se a chave for retomada depois de o pagamento já ter sido gravado, ou se a linha dela em
`requisicoes_idempotentes` já não existir, o serviço encontra o pagamento pela chave. Com os mesmos
`pedido_id`, `valor_centavos` e `metodo`, devolve esse pagamento em vez de gravar outro. Com algum
campo diferente, responde `422 CHAVE_REUTILIZADA`, como o middleware faria.

#### Expiração e limpeza das chaves

A chave só precisa existir enquanto o cliente pode reenviar a requisição. Cada linha de
`requisicoes_idempotentes` nasce com `expira_em` = criação + 24h, e o comando
`idempotencia:limpar-expiradas` apaga as vencidas. Ele roda **de hora em hora** pelo serviço
`scheduler` do Docker (`php artisan schedule:work`), com `withoutOverlapping`, para que uma limpeza
lenta não comece por cima da outra.

O pagamento não é afetado: ele guarda o valor da chave e não tem FK para essa tabela. Se a mesma chave
voltar depois da limpeza, a proteção continua em mais duas camadas:

| Camada | Vale por quanto tempo | O que faz |
|---|---|---|
| Middleware (`requisicoes_idempotentes`) | 24h | devolve a resposta guardada, ou `422` se o corpo mudou |
| `ProcessarPagamento` | sempre | acha o pagamento pela chave: devolve ele, ou `422` se `pedido_id`, `valor_centavos` ou `metodo` mudaram |
| `UNIQUE` em `pagamentos.chave_idempotente` | sempre | o banco recusa um segundo pagamento com a mesma chave |

#### Cenários

| Cenário | O que acontece |
|---|---|
| Clique duplo no "Pagar" | a segunda requisição recebe `409` (ou a resposta salva, se a primeira já terminou) |
| A resposta se perdeu e o cliente tenta de novo | a chave está `CONCLUIDO` → recebe a resposta salva, **sem** nova cobrança |
| Cartão recusado e o cliente tenta de novo | recebe o mesmo `402` salvo, sem chamar o gateway |
| Timeout no gateway | `503`, chave liberada → o retry aprova sem cobrar duas vezes |
| O servidor caiu no meio do pagamento | depois de 5 min, o retry retoma a chave travada |
| Mesma chave com outro valor | `422 CHAVE_REUTILIZADA` |
| Mesma chave dias depois (já apagada pela limpeza) | mesmo corpo → o mesmo pagamento, sem cobrar; corpo diferente → `422 CHAVE_REUTILIZADA` |

### Banco de dados

| Tabela | O que guarda |
|---|---|
| `requisicoes_idempotentes` | uma linha por chave: `chave` (PK), `endpoint`, `hash_corpo`, `status`, `resposta_http`, `resposta_corpo`, datas |
| `pagamentos` | o pagamento: `chave_idempotente`, `pedido_id`, `valor_centavos`, `metodo`, `status`, `gateway_transacao_id`, `motivo_recusa` |

As regras mais importantes estão no **próprio banco**, e não só no código:

- **PK** em `chave`: a mesma chave não é gravada duas vezes.
- **UNIQUE** em `pagamentos.chave_idempotente`: uma chave gera no máximo um pagamento.
- **CHECK**: valor maior que zero, e método e status só com valores conhecidos.

**Não há FK** de `pagamentos` para `requisicoes_idempotentes`, de propósito: a chave é temporária
(`expira_em`, 24h) e o pagamento é permanente. A FK impediria apagar chaves antigas. O valor da chave
fica gravado no pagamento, então continua dando para saber qual chave criou cada pagamento.

`resposta_corpo` é `json`, e não `jsonb`: o `jsonb` reordena as chaves do JSON, e a idempotência
promete devolver a resposta **idêntica** à primeira.

### Acessando o banco (pgAdmin, DBeaver etc.)

| Campo | Valor |
|---|---|
| Host | `localhost` |
| Porta | `5434` |
| Banco | `pagamentos` (testes: `pagamentos_test`) |
| Usuário | `app` |
| Senha | `app` |

> A porta é **5434** (e não a padrão 5432) para não conflitar com um PostgreSQL já instalado na máquina.
> Essas credenciais são apenas para desenvolvimento local.

### Ambiente Docker

| Serviço | O que faz |
|---|---|
| `db` | PostgreSQL |
| `backend` | a API (`php artisan serve`, com 4 workers para atender requisições em paralelo) |
| `scheduler` | roda os agendamentos (`php artisan schedule:work`), como a limpeza das chaves expiradas |
| `frontend` | o React no servidor do Vite; na primeira execução, roda `npm install` |

Por padrão, o `php artisan serve` atende **uma requisição por vez**: duas requisições simultâneas
com a mesma chave nunca se cruzariam. Com `PHP_CLI_SERVER_WORKERS=4` (e `--no-reload`, sem o qual o
Laravel ignora a variável), elas rodam em paralelo de verdade, e a segunda recebe `409`. O custo do
`--no-reload`: mudar o `.env` exige reiniciar o container.

O `scheduler` só sobe depois que o backend fica **saudável** (healthcheck na rota `/up`), porque é o
backend que instala as dependências e roda as migrations. Se os dois fizessem isso ao mesmo tempo,
instalariam na mesma pasta `vendor/` e migrariam em paralelo. O `frontend` também espera o backend.

O navegador fala só com o Vite, que repassa as chamadas a `/api` para o backend (proxy no
`vite.config.ts`). Como tudo fica na mesma origem, não é preciso configurar CORS, e o JavaScript
consegue ler headers da resposta como `Idempotent-Replayed` e `Retry-After`.

### Estrutura

```
Pagamento/
├── backend/                          # aplicação Laravel
│   ├── app/
│   │   ├── Console/Commands/         # LimparChavesExpiradas
│   │   ├── Enums/                    # status e métodos de pagamento
│   │   ├── Gateway/                  # interface GatewayPagamento + GatewayFake
│   │   ├── Http/
│   │   │   ├── Controllers/          # PagamentoController, RequisicaoController
│   │   │   ├── Middleware/           # GarantirIdempotencia
│   │   │   ├── Requests/             # validação do corpo e da busca
│   │   │   └── Resources/            # formato JSON das respostas
│   │   ├── Models/
│   │   └── Services/                 # ProcessarPagamento (regra de negócio)
│   ├── bootstrap/app.php             # formato dos erros da API
│   ├── database/migrations/
│   ├── routes/
│   │   ├── api.php                   # rotas da API
│   │   └── console.php               # agendamento da limpeza
│   └── tests/Feature/
├── frontend/                         # React + TypeScript + Vite (ver frontend/README.md)
│   ├── src/
│   │   ├── api/                      # cliente da API: chave, retries, consulta
│   │   ├── components/               # checkout, painel da demo, linha do tempo, histórico
│   │   └── App.tsx
│   └── vite.config.ts                # proxy /api → backend, Tailwind e Vitest
├── docker/
│   ├── node/                         # Dockerfile e entrypoint do frontend
│   ├── php/                          # Dockerfile e entrypoint do backend
│   └── postgres/init.sql             # cria o banco de testes
└── docker-compose.yml
```
