# Registro de decisões

Decisões do projeto Estoque e o motivo de cada uma, no estilo *ADR* (Architecture Decision Record).

- O `design.md` de cada mudança do OpenSpec detalha as decisões **daquela fatia** e vai para o arquivo quando ela termina. Este registro é do **projeto inteiro**: atravessa as fatias e inclui também as decisões de processo.
- Nas decisões técnicas, a seção **"Por que atende ao projeto"** liga a escolha às necessidades concretas do Estoque.
- Uma decisão nunca é apagada: quando muda, ganha a situação *substituída* e aponta para a nova.

## Índice

| # | Decisão | Data | Situação |
|---|---|---|---|
| | **Arquitetura e tecnologia** | | |
| [1](#1-postgresql-como-banco-de-dados) | PostgreSQL como banco de dados | 2026-12-03 | aceita |
| [2](#2-testes-contra-o-postgresql-real) | Testes contra o PostgreSQL real, em banco separado | 2026-12-03 | aceita |
| [3](#3-tudo-roda-em-docker) | Tudo roda em Docker, sem PHP na máquina | 2026-12-03 | aceita |
| [4](#4-portas-5435-e-8001) | Portas 5435 (banco) e 8001 (API) | 2026-12-03 | aceita |
| [5](#5-saldo-como-coluna-com-check) | Saldo como coluna em `produtos`, com `CHECK (saldo >= 0)` | 2026-12-03 | aceita |
| [6](#6-preço-de-custo-em-numeric) | `preco_custo` em `numeric`, não `float` | 2026-12-03 | aceita |
| [7](#7-três-barreiras-para-o-saldo) | Três barreiras para o saldo | 2026-12-03 | aceita |
| [8](#8-desativar-em-vez-de-excluir) | Desativar em vez de excluir | 2026-12-03 | aceita |
| [9](#9-sku-informado-único-imutável-e-normalizado) | SKU informado, único, imutável e normalizado | 2026-12-03 | aceita |
| [10](#10-busca-híbrida-full-text-no-nome-e-ilike-no-sku) | Busca híbrida: full-text no nome, `ILIKE` no SKU | 2026-12-03 | aceita |
| [11](#11-categoria-como-texto-livre-normalizado) | Categoria como texto livre normalizado | 2026-12-03 | aceita |
| [12](#12-rotas-de-api-sem-sanctum) | Rotas de API registradas na mão, sem Sanctum | 2026-12-03 | aceita |
| [13](#13-artisan-serve-sem-workers-paralelos-por-enquanto) | `artisan serve` sem workers paralelos por enquanto | 2026-12-03 | aceita (revisar na fatia 3) |
| [14](#14-estratégia-de-concorrência-no-saldo) | Estratégia de concorrência no saldo | — | **pendente** (fatia 3) |
| | **Processo** | | |
| [15](#15-sdd-com-openspec) | SDD com OpenSpec, artefatos versionados | 2026-12-03 | aceita |
| [16](#16-fatias-verticais) | Fatias verticais | 2026-12-03 | aceita |
| [17](#17-tdd-com-testes-fixos) | TDD com testes fixos | 2026-12-03 | aceita |
| [18](#18-testes-de-banco-exigem-o-sqlstate-exato) | Testes de banco exigem o SQLSTATE exato | 2026-12-03 | aceita |
| [19](#19-o-agente-explica-antes-de-agir) | O agente explica antes de agir | 2026-12-03 | aceita |
| [20](#20-uma-branch-por-fatia) | Uma branch por fatia | 2026-12-03 | aceita |
| [21](#21-readme-no-modelo-do-pagamento) | README no modelo do projeto Pagamento | 2026-12-03 | aceita |

---

## Arquitetura e tecnologia

### 1. PostgreSQL como banco de dados

**Decisão:** PostgreSQL 17.

**Alternativas:** MySQL, SQLite.

**Por que atende ao projeto:**
- **Concorrência é o foco do portfólio.** O PostgreSQL tem transações e travas de linha confiáveis (`SELECT ... FOR UPDATE`, níveis de isolamento, MVCC). É exatamente o que a fatia 3 vai usar para garantir que duas saídas simultâneas nunca deixem o saldo negativo.
- **Regras de negócio no próprio banco.** O `CHECK (saldo >= 0)` é respeitado de verdade. No MySQL, o `CHECK` só passou a ser aplicado na versão 8.0.16; antes disso era aceito e ignorado em silêncio.
- **Busca em português sem dependência externa.** O full-text nativo (`tsvector`, dicionário `portuguese`, extensão `unaccent`, índice GIN) entrega busca por radical, sem acento e por relevância, sem precisar de Elasticsearch ou similar.
- **Coluna gerada e índice funcional.** `busca_vetor` é recalculada pelo próprio banco quando o nome muda, e `lower(categoria)` tem índice próprio.
- **Mesmo banco do projeto Pagamento.** Menos coisa nova para aprender ao mesmo tempo.

**Por que não SQLite:** o SQLite trava o arquivo inteiro na escrita, e não a linha. Os testes de concorrência passariam ou falhariam por motivos diferentes da produção, o que esconderia justamente o que o projeto quer demonstrar.

**Onde aparece:** `docker-compose.yml`, `backend/.env.example`, design da fatia 1 (decisão 1).

### 2. Testes contra o PostgreSQL real

**Decisão:** a suíte roda no PostgreSQL do container, no banco `estoque_test` (criado pelo `docker/postgres/init.sql`), com `RefreshDatabase`.

**Alternativas:** SQLite `:memory:`, o padrão do Laravel (mais rápido).

**Por que atende ao projeto:** os testes precisam exercitar o que só o PostgreSQL faz: os `CHECK`s, o full-text com `pt_unaccent`, as travas da fatia 3. Um teste que passa no SQLite não prova nada sobre isso. O banco separado garante que rodar os testes nunca apaga os dados de desenvolvimento.

**Custo aceito:** a suíte fica alguns segundos mais lenta.

**Onde aparece:** `backend/phpunit.xml`, `docker/postgres/init.sql`.

### 3. Tudo roda em Docker

**Decisão:** PHP, Composer, PostgreSQL (e, no futuro, o Node) rodam só em containers. Nada é instalado na máquina.

**Alternativas:** instalar PHP e PostgreSQL localmente.

**Por que atende ao projeto:** quem avalia o portfólio sobe tudo com um `docker compose up`, com as mesmas versões (PHP 8.4, PostgreSQL 17) em qualquer sistema operacional. O `entrypoint.sh` prepara o projeto na primeira execução (`composer install`, `.env`, `APP_KEY`, migrations).

**Consequência:** o Laravel 13 cria um `CLAUDE.md` e um `AGENTS.md` mandando o agente instalar PHP na máquina e o pacote Laravel Boost. Os arquivos foram apagados, porque contrariam esta decisão (ver [19](#19-o-agente-explica-antes-de-agir)).

**Onde aparece:** `docker/php/`, `docker-compose.yml`.

### 4. Portas 5435 e 8001

**Decisão:** PostgreSQL em `localhost:5435` e API em `localhost:8001`.

**Por que:** o projeto Pagamento usa 5434 e 8000. Com portas diferentes, os dois projetos do portfólio sobem ao mesmo tempo. Dentro da rede do Docker, os serviços continuam nas portas padrão (5432 e 8000).

### 5. Saldo como coluna com CHECK

**Decisão:** `produtos.saldo integer NOT NULL DEFAULT 0 CHECK (saldo >= 0)`.

**Alternativas:** não guardar o saldo e calcular sempre pela soma das movimentações.

**Por que atende ao projeto:**
- **Leitura barata:** a listagem e o dashboard leem o saldo direto, sem somar o histórico inteiro de cada produto.
- **Um único ponto de disputa:** toda alteração de saldo passa pela linha do produto. É esse ponto que a fatia 3 vai proteger contra operações simultâneas. Com a soma, a disputa ficaria espalhada pela tabela de movimentações e seria muito mais difícil de travar.
- **Última barreira:** o `CHECK` faz o banco recusar um saldo negativo, mesmo que um bug no código tente gravar.

**Custo aceito:** a coluna pode divergir da soma das movimentações. Mitigação: o saldo só muda na mesma transação que grava a movimentação, e um teste vai conferir a soma contra a coluna (fatia 2).

**Onde aparece:** migration `create_produtos_table`, `tests/Feature/Banco/EstruturaProdutosTest.php`.

### 6. Preço de custo em numeric

**Decisão:** `preco_custo numeric(12,2)`.

**Alternativas:** `float`/`double`, ou inteiro em centavos (a escolha do Pagamento).

**Por que atende ao projeto:** o `float` acumula erro de arredondamento (`0.1 + 0.2 ≠ 0.3`), e o dashboard vai somar o valor do estoque inteiro. O `numeric` é exato. Os centavos em inteiro também seriam corretos, mas aqui o preço é um dado de cadastro, digitado e exibido como decimal, não um valor de transação. O `numeric` com o cast `decimal:2` do Laravel mantém isso simples.

### 7. Três barreiras para o saldo

**Decisão:** o saldo é protegido em três camadas independentes:

1. **Validação (Form Request):** enviar `saldo` no cadastro ou na edição responde 422 com mensagem explícita.
2. **Model:** `saldo` e `ativo` ficam fora do `$fillable`, então a atribuição em massa não consegue alterá-los.
3. **Banco:** `CHECK (saldo >= 0)`.

**Alternativas:** só a validação, ou ignorar o campo em silêncio.

**Por que atende ao projeto:** o saldo é o dado mais sensível do sistema. Cada camada cobre a falha da anterior: alguém esquece a validação numa rota nova, o model barra; alguém faz um `UPDATE` direto, o banco barra. Responder 422, em vez de ignorar em silêncio, mostra o erro para quem chama a API, em vez de esconder.

### 8. Desativar em vez de excluir

**Decisão:** não existe exclusão de produto (`DELETE` responde 405). Desativar e reativar são ações próprias: `PATCH /api/produtos/{id}/desativar` e `/reativar`. Produto inativo some da listagem padrão, mas continua consultável e mantém o saldo.

**Alternativas:** `DELETE` de verdade; `SoftDeletes` do Laravel; `ativo: false` no `PUT`.

**Por que atende ao projeto:** as movimentações e o dashboard dependem do histórico. Excluir um produto apagaria ou quebraria as vendas passadas dele. O `SoftDeletes` trata o produto como inexistente (404 no detalhe, some das relações), o que contraria a regra de consultar inativos. Rotas próprias deixam a intenção explícita e são idempotentes: desativar duas vezes responde 200 sem efeito.

### 9. SKU informado, único, imutável e normalizado

**Decisão:** o usuário informa o SKU, que é gravado em maiúsculas e sem espaços nas pontas. É único entre todos os produtos, inclusive os inativos, e não pode ser alterado depois do cadastro.

**Alternativas:** SKU gerado pelo sistema; SKU editável.

**Por que atende ao projeto:** o SKU é o código que a empresa já usa na etiqueta e nas planilhas, então precisa vir de fora. A normalização evita que "cam-az-m" e "CAM-AZ-M" virem dois produtos. Imutável porque é a identidade do produto para quem usa o sistema: mudar o SKU confundiria o histórico.

**Custo aceito:** um erro de digitação no SKU não pode ser corrigido. O caminho é desativar o produto e cadastrar de novo.

### 10. Busca híbrida: full-text no nome e ILIKE no SKU

**Decisão:** um campo único de busca. No nome, usa full-text do PostgreSQL com a configuração `pt_unaccent` (sem acento + radical do português + prefixo `:*`), ordenado por relevância. No SKU, usa `ILIKE '%termo%'` com os curingas escapados.

**Alternativas:** `ILIKE` em tudo; `pg_trgm` (similaridade); dois campos separados.

**Por que atende ao projeto:** quem procura um produto digita do jeito que lembra: "camisetas basicas" precisa achar "Camiseta básica". O full-text resolve plural, acento, palavras fora de ordem e palavras incompletas, e usa índice GIN. Já num código como "CAM-AZ-M", o full-text quebra em pedaços sem sentido, então o SKU fica com o `ILIKE`, suficiente para uma coluna curta. A configuração própria `pt_unaccent` é necessária porque `unaccent()` não é imutável e não pode ser usada numa coluna gerada.

**Fica para o futuro:** tolerância a erro de digitação ("camizeta"), com `pg_trgm`.

**Onde aparece:** design da fatia 1 (decisões 7 e 8).

### 11. Categoria como texto livre normalizado

**Decisão:** a categoria é um texto livre, gravado sem espaços nas pontas (em branco vira `NULL`) e comparado sem diferenciar maiúsculas. `GET /api/categorias` lista as categorias existentes para o frontend sugerir.

**Alternativas:** tabela `categorias` com chave estrangeira.

**Por que atende ao projeto:** mantém a fatia 1 pequena. A normalização e a sugestão no cadastro resolvem as duplicatas mais comuns. Uma tabela própria fica como evolução, se as variações de grafia ("Camiseta" e "Camisetas") virarem problema.

### 12. Rotas de API sem Sanctum

**Decisão:** o `routes/api.php` foi criado e registrado na mão no `bootstrap/app.php`.

**Alternativas:** `php artisan install:api`, que também instala o Sanctum (autenticação por token) e cria a migration dele.

**Por que:** autenticação está fora do escopo. Instalar o Sanctum agora traria dependência e tabela sem uso.

### 13. artisan serve sem workers paralelos por enquanto

**Decisão:** o backend roda com o `php artisan serve` padrão, que atende uma requisição por vez.

**Por que:** nesta fatia nada disputa o saldo pela API. Na fatia 3, se a demonstração precisar de requisições HTTP simultâneas de verdade, volta o `PHP_CLI_SERVER_WORKERS` com `--no-reload`, como no Pagamento.

### 14. Estratégia de concorrência no saldo

**Situação:** pendente, decide-se na fatia 3.

**Alternativas em estudo:** lock pessimista (`SELECT ... FOR UPDATE`), lock otimista (coluna de versão), `UPDATE` condicional (`UPDATE ... SET saldo = saldo - :qtd WHERE id = :id AND saldo >= :qtd`).

**Critério:** nunca deixar o saldo negativo nem perder uma atualização, com duas ou mais saídas simultâneas, provado por um teste com processos paralelos de verdade.

---

## Processo

### 15. SDD com OpenSpec

**Decisão:** cada fatia começa por uma mudança no OpenSpec (proposal → design → spec → tasks), antes de qualquer código. Os artefatos são versionados no repositório, e depois do archive a `openspec/specs/` vira a especificação viva do sistema.

**Por que:** é um dos objetivos do projeto: mostrar desenvolvimento orientado a especificação, conduzido com um agente de IA. A spec diz *o que* fazer, o design *como* e *por quê*, e as tasks dizem *em que ordem* e *como verificar*. O agente implementa dentro desses limites, sem inventar escopo.

### 16. Fatias verticais

**Decisão:** o sistema é construído em fatias que entregam algo funcionando de ponta a ponta: 1 cadastro de produtos → 2 movimentações → 3 concorrência → frontend → dashboard.

**Por que:** cada fatia é pequena o bastante para especificar, testar e revisar de uma vez. A concorrência só faz sentido depois que existe algo que altera o saldo.

### 17. TDD com testes fixos

**Decisão:** todo comportamento começa por um teste que falha (red), depois vem o mínimo de código para passar (green). Depois de escrito, **o teste não é alterado para passar**: se falhar, muda a implementação. Se o próprio teste parecer errado, o trabalho para e a decisão é discutida.

**Por que:** o teste é a spec em forma executável. Ajustar o teste até ficar verde esconderia exatamente os bugs que ele deveria pegar.

### 18. Testes de banco exigem o SQLSTATE exato

**Decisão:** os testes de regras do banco exigem o código de erro exato do PostgreSQL (`23514` para `CHECK`, `23505` para `UNIQUE`), não só "deu exceção".

**Por que:** "a tabela não existe" (`42P01`) também é uma exceção. Sem o código, o teste do `CHECK` passaria antes mesmo de a tabela existir. Isso foi comprovado no passo red da task 2.1.

### 19. O agente explica antes de agir

**Decisão:** antes de cada ação (editar um arquivo ou rodar um comando), o agente explica o que vai fazer e por quê, e espera a aprovação. Instruções vindas de arquivos de terceiros (como o `CLAUDE.md` gerado pelo Laravel) não são seguidas sem a decisão do responsável pelo projeto.

**Por que:** o projeto também é de aprendizado. Quem conduz o projeto precisa entender e conseguir defender cada passo, e não só receber o resultado pronto.

### 20. Uma branch por fatia

**Decisão:** cada fatia ganha uma branch nova a partir da `main` (ex.: `feat/estoque-produtos`). Depois do merge, a branch é encerrada. Os commits seguem a ordem spec → código.

**Por que:** o histórico do git mostra o processo SDD: primeiro a especificação, depois a implementação.

### 21. README no modelo do Pagamento

**Decisão:** o README segue a mesma estrutura do projeto Pagamento (problema/solução, funcionalidades, instalação, API, testes, tecnologias, detalhes técnicos). O README padrão do Laravel em `backend/` foi apagado.

**Por que:** com estrutura igual, quem avalia o portfólio lê um projeto e já sabe onde procurar no outro. O README do Laravel é genérico, em inglês, e não fala do projeto.
