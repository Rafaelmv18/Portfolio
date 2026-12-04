# Design: Cadastro de Produtos

## Contexto

O diretório `Estoque/` só tem a pasta `openspec/`. Ainda não há código, Docker nem banco. A motivação está em `proposal.md` e o comportamento esperado em `specs/produtos/spec.md`.

O projeto irmão `Pagamento/` já resolveu a mesma montagem (Laravel + PostgreSQL + Docker + PHPUnit) e serve de referência de organização:

```
Estoque/
  backend/            <- projeto Laravel
  docker/
    php/              <- Dockerfile + entrypoint (composer install, migrate)
  docker-compose.yml  <- db (postgres) + backend
```

O serviço `frontend` só entra na fatia do React.

## Objetivos / Não objetivos

**Objetivos:**
- Ambiente reproduzível com `docker compose up`, com os testes rodando dentro do container.
- Modelo de produto pronto para receber as movimentações e a concorrência das próximas fatias sem precisar de migração destrutiva.
- Regras do cadastro garantidas no backend e cobertas por testes de feature (HTTP), escritos antes da implementação.

**Não objetivos:**
- Estratégia de concorrência sobre o saldo. Nesta fatia nada escreve no saldo, então não há disputa. A comparação entre as alternativas (lock pessimista, lock otimista, UPDATE condicional) fica para o design da fatia de concorrência.
- Paginação da listagem.
- Busca tolerante a erro de digitação ("camizeta" achar "camiseta"). Pode vir no futuro com `pg_trgm` (ver decisão 7).

## Decisões

### 1. PostgreSQL, igual ao projeto Pagamento

**Alternativas:** MySQL, SQLite.

**Por quê:** a fatia de concorrência vai depender de garantias reais de transação e lock (`SELECT ... FOR UPDATE`, `CHECK`). Com o PostgreSQL desde a fatia 1, os testes rodam no mesmo banco da produção. O SQLite foi descartado porque o comportamento de lock dele é diferente e mascararia justamente o que o projeto quer demonstrar. Repetir o banco do Pagamento também diminui o que há para aprender ao mesmo tempo.

### 2. Testes contra o PostgreSQL do container, não contra SQLite em memória

**Alternativa:** SQLite `:memory:` (mais rápido).

**Por quê:** mesmo motivo da decisão 1. A suíte usa um banco de testes separado no mesmo PostgreSQL, com `RefreshDatabase`.

### 3. Saldo como coluna em `produtos`, com `CHECK (saldo >= 0)` desde já

```
produtos
+----------------+---------------+-------------------------------+
| id             | bigint PK     |                               |
| sku            | varchar(50)   | UNIQUE, NOT NULL              |
| nome           | varchar(255)  | NOT NULL                      |
| categoria      | varchar(100)  | NULL                          |
| preco_custo    | numeric(12,2) | NOT NULL, CHECK (>= 0)        |
| estoque_minimo | integer       | NOT NULL, CHECK (>= 0)        |
| saldo          | integer       | NOT NULL DEFAULT 0, CHECK >=0 |
| ativo          | boolean       | NOT NULL DEFAULT true         |
| timestamps     |               |                               |
+----------------+---------------+-------------------------------+
```

**Alternativa:** calcular o saldo sempre pela soma das movimentações, sem coluna.

**Por quê:** guardar o saldo numa coluna deixa as leituras baratas (listagem e dashboard) e cria um único ponto de disputa, que é a linha do produto. É esse ponto que a fatia de concorrência vai proteger. O `CHECK (saldo >= 0)` funciona como última barreira no banco: mesmo que um bug na aplicação tente gravar um saldo negativo, o banco recusa. As movimentações (fatia 2) ficam como histórico, e a soma delas deve sempre bater com a coluna.

`preco_custo` é `numeric`, e não `float`, para não acumular erro de arredondamento no valor do estoque.

### 4. Defesa em duas camadas para os campos protegidos

- **Validação (Form Request):** `sku` na edição e `saldo` no cadastro ou na edição são recusados com 422 e mensagem explícita, como pede a spec. Ignorar o campo em silêncio esconderia o erro de quem chama a API.
- **Model:** `saldo` e `ativo` ficam fora do `$fillable`. Mesmo que alguém esqueça a validação no futuro, a atribuição em massa não consegue alterar esses campos. O `sku` é preenchível só na criação.

### 5. Desativar e reativar como ações próprias

```
PATCH /api/produtos/{id}/desativar
PATCH /api/produtos/{id}/reativar
```

**Alternativa:** enviar `ativo: false` no `PUT /api/produtos/{id}`.

**Por quê:** como decidido no explore, desativar é um ato explícito e não um campo de formulário. Com rotas próprias, a intenção fica clara no log e na API, e as duas operações ficam idempotentes (desativar um produto inativo responde 200 sem efeito).

**Alternativa descartada:** `SoftDeletes` do Laravel. Ele trata o produto "excluído" como inexistente nas consultas padrão (404 no detalhe, some das relações). Isso contraria a spec, que exige consultar produtos inativos e mantê-los nos relatórios.

### 6. Rotas

| Método | Rota | Ação |
|---|---|---|
| GET | `/api/produtos` | lista os ativos. Parâmetros combináveis: `busca`, `categoria`, `incluir_inativos=1` |
| GET | `/api/categorias` | categorias distintas, em ordem alfabética (`?busca=` filtra por parte do nome) |
| POST | `/api/produtos` | cadastra |
| GET | `/api/produtos/{id}` | detalhe |
| PUT | `/api/produtos/{id}` | edita os campos editáveis |
| PATCH | `/api/produtos/{id}/desativar` | desativa |
| PATCH | `/api/produtos/{id}/reativar` | reativa |

Não existe rota `DELETE`. Uma requisição `DELETE` em `/api/produtos/{id}` cai no 405 do roteador do Laravel, porque a rota existe para outros métodos. As respostas usam um API Resource para fixar o formato do JSON.

### 7. Busca híbrida: full-text no nome, `ILIKE` no SKU

```
GET /api/produtos?busca=camis azul

  busca --+--> nome: busca_vetor @@ to_tsquery('pt_unaccent', 'camis:* & azul:*') --+
          |                                                                         +--> OR
          +--> sku:  sku ILIKE '%CAMIS AZUL%'                                     --+
                         |
           + filtros (ativo, categoria)
           + ORDER BY ts_rank(busca_vetor, consulta) DESC, nome
```

**Alternativas consideradas:**

| Opção | Radical/plural | Acento | Palavra incompleta | Índice | Erro de digitação |
|---|---|---|---|---|---|
| `ILIKE '%x%'` em tudo | não | não | sim | não (lê a tabela toda) | não |
| `pg_trgm` (similaridade) | não | com `unaccent` | sim | GIN trigram | **sim** |
| **Full-text (escolhida)** | **sim** | **com `pt_unaccent`** | **sim (prefixo `:*`)** | **GIN** | não |
| Dois campos (SKU e nome separados) | descartado no explore: dá mais trabalho para quem usa | | | | |

**Por quê:** o full-text entende o português (radical, palavras fora de ordem, ranking por relevância), que é o que um nome de produto pede. Ele é ruim para códigos: "CAM-AZ-M" seria quebrado em pedaços sem sentido. Por isso o SKU continua com `ILIKE`, que é suficiente para uma coluna curta. O `pg_trgm` fica como evolução futura, se a tolerância a erro de digitação fizer falta.

**Montagem segura da consulta:** o texto digitado nunca vai cru para o `to_tsquery`, onde `&`, `|`, `!` e `:` causariam erro de sintaxe. A aplicação separa as palavras, mantém só letras e números, acrescenta `:*` a cada uma e junta tudo com `&`. O resultado vai como parâmetro (binding). Se não sobrar nenhuma palavra válida, só a parte do SKU é aplicada. No `ILIKE`, os caracteres `%`, `_` e `\` digitados são escapados para não virarem curinga.

### 8. Configuração `pt_unaccent` e coluna `busca_vetor` gerada

```sql
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE TEXT SEARCH CONFIGURATION pt_unaccent (COPY = portuguese);
ALTER TEXT SEARCH CONFIGURATION pt_unaccent
  ALTER MAPPING FOR hword, hword_part, word WITH unaccent, portuguese_stem;

ALTER TABLE produtos ADD COLUMN busca_vetor tsvector
  GENERATED ALWAYS AS (to_tsvector('pt_unaccent', nome)) STORED;
CREATE INDEX produtos_busca_vetor_idx ON produtos USING GIN (busca_vetor);
```

**Alternativa:** `to_tsvector('portuguese', unaccent(nome))` direto na coluna gerada.

**Por quê:** colunas geradas e índices só aceitam funções imutáveis, e o `unaccent()` não é. A configuração de busca própria tira o acento **dentro** do dicionário, antes do radical, e `to_tsvector` com uma configuração fixa é imutável. A mesma `pt_unaccent` é usada na consulta, o que garante que o texto gravado e o buscado passam pelo mesmo tratamento. Como a coluna é gerada, o Postgres a recalcula sozinho quando o nome muda, sem lógica na aplicação. Ela fica fora do API Resource, porque é um detalhe interno.

### 9. Categoria como texto normalizado

- **Ao gravar:** a aplicação remove os espaços das pontas, e uma string vazia vira `NULL`.
- **Filtro** `?categoria=`: `lower(categoria) = lower(?)`, com índice em `lower(categoria)`.
- **`GET /api/categorias`:** `GROUP BY lower(categoria)`, exibindo `MIN(categoria)` como grafia representativa, ignorando `NULL`, com `?busca=` aplicando `ILIKE` escapado e ordem alfabética. Considera todos os produtos, inclusive os inativos.

**Alternativa:** tabela `categorias` com chave estrangeira. Descartada nesta fatia por estar fora do escopo. A normalização resolve as duplicatas mais comuns, e o frontend vai sugerir as categorias existentes no cadastro usando o mesmo endpoint.

## Riscos / Trade-offs

- **[A coluna `saldo` pode divergir da soma das movimentações]** → Nas próximas fatias, o saldo só é alterado dentro da mesma transação que grava a movimentação. Um teste vai conferir a soma contra a coluna.
- **[O SKU imutável impede corrigir um erro de digitação]** → É aceito: o produto errado pode ser desativado e cadastrado de novo com o SKU correto. Fica registrado como limitação conhecida.
- **[Os testes no PostgreSQL são mais lentos que no SQLite]** → Aceitável para o tamanho do projeto e necessário para a fatia de concorrência.
- **[O SKU único é sensível a maiúsculas e minúsculas ("cam-az-m" ≠ "CAM-AZ-M")]** → O SKU é normalizado para maiúsculas e sem espaços nas pontas antes de validar e gravar.
- **[O radical e o prefixo podem interagir mal: o `to_tsquery` aplica o dicionário a "camis:*" e pode reduzir o termo antes de usá-lo como prefixo]** → Os cenários da spec (palavra incompleta, plural, acento) viram testes contra o Postgres real. Se algum falhar, a parte de prefixo passa a usar uma configuração sem radical (`simple` + `unaccent`), combinada por OR com a consulta em português.
- **[Variações de grafia além de caixa e espaços ("Camiseta" vs "Camisetas") continuam duplicando categorias]** → É uma limitação aceita do texto livre. A sugestão de categorias existentes no cadastro (frontend) reduz o problema, e o cadastro próprio de categorias fica como evolução futura.
