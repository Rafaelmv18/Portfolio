# Tasks: Cadastro de Produtos

Cada task de comportamento segue o ciclo TDD: **red** (escrever o teste e ver falhar), **green** (o mínimo para passar) e **refactor**. Os testes são de feature (HTTP) em `backend/tests/Feature/Produtos/` e rodam com `docker compose exec backend php artisan test`.

## 1. Ambiente (Docker + Laravel + PostgreSQL)

- [x] 1.1 Criar `docker/php` (Dockerfile + entrypoint com composer install e migrate) e o `docker-compose.yml` com os serviços `db` (postgres:17) e `backend`, tomando o `Pagamento/` como referência. Verificar: `docker compose up` sobe os dois serviços saudáveis.
- [x] 1.2 Criar o projeto Laravel em `backend/`, configurado para o PostgreSQL do container, com um banco de testes separado (`phpunit.xml`). Verificar: `php artisan test` roda dentro do container e os testes de exemplo passam.
- [x] 1.3 Habilitar as rotas de API (`routes/api.php`) e remover os testes de exemplo. Verificar: `GET /up` responde 200 e `php artisan route:list` mostra o prefixo `api`.

## 2. Modelo e tabela `produtos`

- [x] 2.1 Criar a migration de `produtos` com as colunas e constraints do design (`UNIQUE sku`, `CHECK` em `preco_custo`, `estoque_minimo` e `saldo`, `saldo DEFAULT 0`, `ativo DEFAULT true`), o model `Produto` (sem `saldo`/`ativo` no `$fillable`) e a factory. Verificar: teste que tenta gravar `saldo = -1` direto no banco e recebe erro de constraint.
- [ ] 2.2 Criar a migration de busca: extensão `unaccent`, configuração `pt_unaccent`, coluna gerada `busca_vetor` com índice GIN e índice em `lower(categoria)` (decisões 8 e 9). Verificar: teste que grava "Camisetas Básicas" e confere que `busca_vetor` contém os lexemas `camiset` e `basic`.

## 3. Cadastro

- [ ] 3.1 [red→green] Cadastro válido responde 201 com saldo 0 e ativo verdadeiro (`POST /api/produtos` + Form Request + API Resource). Verificar: teste "cadastro com dados válidos" passa.
- [ ] 3.2 [red→green] Campos obrigatórios ausentes respondem 422 por campo e nenhum produto é criado. Verificar: teste passa.
- [ ] 3.3 [red→green] SKU normalizado (maiúsculas, sem espaços nas pontas) e único, inclusive contra produto inativo e com outra caixa. Verificar: testes "SKU normalizado", "SKU já existente", "SKU de produto inativo" e "SKU duplicado com outra caixa" passam.
- [ ] 3.4 [red→green] `preco_custo` e `estoque_minimo` negativos respondem 422, zero é aceito e `estoque_minimo` precisa ser inteiro. Verificar: testes passam.
- [ ] 3.5 [red→green] Enviar `saldo` no cadastro responde 422. Verificar: teste "saldo informado no cadastro" passa.
- [ ] 3.6 [red→green] Categoria gravada sem espaços nas pontas e categoria em branco gravada como ausente. Verificar: testes "espaços nas pontas" e "categoria em branco" (cadastro) passam.

## 4. Consulta e listagem

- [ ] 4.1 [red→green] `GET /api/produtos/{id}` responde 200 com todos os campos, inclusive para produto inativo, e 404 para produto inexistente. Verificar: testes passam.
- [ ] 4.2 [red→green] `GET /api/produtos` lista só os ativos, ordenados por nome, e `?incluir_inativos=1` lista todos com o campo `ativo`. Verificar: testes "ordem padrão", "listagem padrão" e "listagem incluindo inativos" passam.
- [ ] 4.3 [red→green] `?busca=` pelo nome com full-text: palavra incompleta, variação da palavra, sem acento, fora de ordem e todas as palavras precisam casar, com montagem segura da consulta. Verificar: os cenários correspondentes e "caracteres especiais" passam contra o Postgres. Se algum de prefixo/radical falhar, aplicar a mitigação do design.
- [ ] 4.4 [red→green] `?busca=` por parte do SKU (`ILIKE` com escape), ordenação por relevância, busca vazia ignorada, nenhum resultado com lista vazia e respeito à situação do produto. Verificar: testes "parte do SKU", "busca vazia", "nenhum resultado" e "busca respeita a situação do produto" passam.
- [ ] 4.5 [red→green] `?categoria=` exato e sem diferenciar caixa, combinável com `busca` e `incluir_inativos`. Verificar: testes "filtro sem diferenciar caixa", "filtro não é parcial" e "busca e categoria combinadas" passam.
- [ ] 4.6 [red→green] `GET /api/categorias` com categorias distintas (sem diferenciar caixa), em ordem alfabética, `?busca=` parcial, sem itens vazios e incluindo as de produtos inativos. Verificar: testes "sem repetição", "filtro por parte do nome" e "produto sem categoria" passam.

## 5. Edição

- [ ] 5.1 [red→green] `PUT /api/produtos/{id}` edita `nome`, `categoria`, `preco_custo` e `estoque_minimo` com as mesmas validações do cadastro, e responde 404 para produto inexistente. Verificar: testes "edição válida", "produto inexistente", os de valores negativos na edição e "categoria em branco" na edição passam.
- [ ] 5.2 [red→green] Enviar `sku` ou `saldo` na edição responde 422 e não altera o produto. Verificar: testes "tentativa de alterar o SKU" e "saldo informado na edição" passam.

## 6. Desativar, reativar e não excluir

- [ ] 6.1 [red→green] `PATCH /api/produtos/{id}/desativar` deixa ativo falso, preserva o saldo e é idempotente. Verificar: testes "desativar produto ativo" (com saldo 3 via factory) e "desativar produto já inativo" passam.
- [ ] 6.2 [red→green] `PATCH /api/produtos/{id}/reativar` deixa ativo verdadeiro, preserva o saldo e é idempotente. Verificar: testes passam.
- [ ] 6.3 [red→green] `DELETE /api/produtos/{id}` responde 405 e o produto continua existindo. Verificar: teste "tentativa de exclusão" passa.

## 7. Fechamento

- [ ] 7.1 Escrever o `Estoque/README.md` com como subir o ambiente, rodar os testes e a tabela de endpoints, incluindo os parâmetros `busca`, `categoria` e `incluir_inativos` e um resumo de como a busca funciona. Verificar: seguindo o README do zero (`docker compose down -v` e `up`), a suíte inteira passa.

## Workflow follow-up

- Revisar a mudança e abrir o PR da branch `feat/estoque-produtos`.
- Arquivar a mudança com `/openspec-archive-change` depois do merge.
