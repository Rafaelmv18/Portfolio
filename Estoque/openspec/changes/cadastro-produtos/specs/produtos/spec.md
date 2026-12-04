# Spec Delta: produtos

## Purpose

Manter o cadastro dos produtos controlados pelo estoque: identidade (SKU), dados de apoio à decisão (categoria, preço de custo, estoque mínimo), saldo atual e situação (ativo ou inativo). É a base das movimentações e do dashboard.

## ADDED Requirements

### Requirement: Cadastrar produto
O sistema DEVE permitir cadastrar um produto informando `sku`, `nome`, `categoria`, `preco_custo` e `estoque_minimo`. O produto recém-cadastrado DEVE ter saldo 0 e estar ativo.

#### Scenario: Cadastro com dados válidos
- **WHEN** o usuário cadastra um produto com sku "CAM-AZ-M", nome "Camiseta azul M", categoria "Camisetas", preco_custo 25.90 e estoque_minimo 5
- **THEN** o sistema responde 201 com o produto criado
- **AND** o produto tem saldo 0 e ativo verdadeiro

#### Scenario: Campos obrigatórios ausentes
- **WHEN** o usuário tenta cadastrar um produto sem sku ou sem nome
- **THEN** o sistema responde 422 indicando cada campo obrigatório ausente
- **AND** nenhum produto é criado

### Requirement: SKU único
O `sku` DEVE ser único entre todos os produtos, ativos ou inativos. Ele DEVE ser gravado em maiúsculas e sem espaços nas pontas, e a unicidade DEVE ser verificada depois dessa normalização.

#### Scenario: SKU normalizado
- **WHEN** o usuário cadastra um produto com sku " cam-az-m "
- **THEN** o produto é gravado com sku "CAM-AZ-M"

#### Scenario: SKU duplicado com outra caixa
- **GIVEN** existe um produto com sku "CAM-AZ-M"
- **WHEN** o usuário tenta cadastrar outro produto com sku "cam-az-m"
- **THEN** o sistema responde 422 indicando que o sku já está em uso

#### Scenario: SKU já existente
- **GIVEN** existe um produto com sku "CAM-AZ-M"
- **WHEN** o usuário tenta cadastrar outro produto com sku "CAM-AZ-M"
- **THEN** o sistema responde 422 indicando que o sku já está em uso

#### Scenario: SKU de produto inativo
- **GIVEN** existe um produto inativo com sku "CAM-AZ-M"
- **WHEN** o usuário tenta cadastrar outro produto com sku "CAM-AZ-M"
- **THEN** o sistema responde 422 indicando que o sku já está em uso

### Requirement: Valores numéricos não negativos
O `preco_custo` e o `estoque_minimo` NÃO DEVEM ser negativos, nem no cadastro nem na edição. O `estoque_minimo` DEVE ser um número inteiro.

#### Scenario: Preço de custo negativo
- **WHEN** o usuário cadastra ou edita um produto com preco_custo -1
- **THEN** o sistema responde 422 indicando o campo preco_custo

#### Scenario: Estoque mínimo negativo
- **WHEN** o usuário cadastra ou edita um produto com estoque_minimo -1
- **THEN** o sistema responde 422 indicando o campo estoque_minimo

#### Scenario: Zero é permitido
- **WHEN** o usuário cadastra um produto com preco_custo 0 e estoque_minimo 0
- **THEN** o sistema responde 201

### Requirement: Editar produto
O sistema DEVE permitir editar `nome`, `categoria`, `preco_custo` e `estoque_minimo` de um produto existente, aplicando as mesmas validações do cadastro.

#### Scenario: Edição válida
- **GIVEN** existe o produto "CAM-AZ-M" com nome "Camiseta azul M"
- **WHEN** o usuário altera o nome para "Camiseta básica azul M"
- **THEN** o sistema responde 200 com o produto atualizado

#### Scenario: Produto inexistente
- **WHEN** o usuário tenta editar um produto que não existe
- **THEN** o sistema responde 404

### Requirement: SKU imutável
Depois do cadastro, o `sku` de um produto NÃO DEVE poder ser alterado.

#### Scenario: Tentativa de alterar o SKU
- **GIVEN** existe o produto "CAM-AZ-M"
- **WHEN** o usuário envia uma edição com sku "CAM-AZ-G"
- **THEN** o sistema responde 422 indicando que o sku não pode ser alterado
- **AND** o produto continua com sku "CAM-AZ-M"

### Requirement: Saldo não editável diretamente
O saldo de um produto NÃO DEVE poder ser definido no cadastro nem alterado pela edição. Ele só pode mudar por movimentações de estoque.

#### Scenario: Saldo informado no cadastro
- **WHEN** o usuário cadastra um produto enviando saldo 50
- **THEN** o sistema responde 422 indicando que o saldo não pode ser informado

#### Scenario: Saldo informado na edição
- **GIVEN** existe o produto "CAM-AZ-M" com saldo 0
- **WHEN** o usuário envia uma edição com saldo 50
- **THEN** o sistema responde 422 indicando que o saldo não pode ser alterado
- **AND** o saldo continua 0

### Requirement: Desativar produto
O sistema DEVE permitir desativar um produto ativo, mesmo que ele tenha saldo maior que zero. A desativação NÃO DEVE excluir o produto nem alterar seu saldo.

#### Scenario: Desativar produto ativo
- **GIVEN** existe o produto ativo "CAM-AZ-M" com saldo 3
- **WHEN** o usuário desativa o produto
- **THEN** o sistema responde 200 com ativo falso
- **AND** o saldo continua 3

#### Scenario: Desativar produto já inativo
- **GIVEN** o produto "CAM-AZ-M" está inativo
- **WHEN** o usuário desativa o produto novamente
- **THEN** o sistema responde 200 e o produto continua inativo

### Requirement: Reativar produto
O sistema DEVE permitir reativar um produto inativo, que volta ao estado ativo com o mesmo saldo que tinha.

#### Scenario: Reativar produto inativo
- **GIVEN** o produto "CAM-AZ-M" está inativo com saldo 3
- **WHEN** o usuário reativa o produto
- **THEN** o sistema responde 200 com ativo verdadeiro
- **AND** o saldo continua 3

#### Scenario: Reativar produto já ativo
- **GIVEN** o produto "CAM-AZ-M" está ativo
- **WHEN** o usuário reativa o produto
- **THEN** o sistema responde 200 e o produto continua ativo

### Requirement: Produto nunca é excluído
O sistema NÃO DEVE oferecer exclusão definitiva de produtos, para preservar o histórico usado pelos relatórios.

#### Scenario: Tentativa de exclusão
- **WHEN** o usuário tenta excluir um produto
- **THEN** o sistema não oferece essa operação (responde 405)
- **AND** o produto continua existindo

### Requirement: Categoria normalizada
A `categoria` DEVE ser gravada sem espaços nas pontas, no cadastro e na edição. Uma categoria vazia ou só com espaços DEVE ser gravada como ausente.

#### Scenario: Espaços nas pontas
- **WHEN** o usuário cadastra um produto com categoria " Camisetas "
- **THEN** o produto é gravado com categoria "Camisetas"

#### Scenario: Categoria em branco
- **WHEN** o usuário cadastra ou edita um produto com categoria "   "
- **THEN** o produto fica sem categoria

### Requirement: Listar produtos
O sistema DEVE listar os produtos. Por padrão, a listagem DEVE trazer só os produtos ativos, com a opção de incluir também os inativos. Sem termo de busca, a listagem DEVE vir ordenada por nome.

#### Scenario: Ordem padrão
- **GIVEN** existem os produtos ativos "Meia branca" e "Camiseta azul M"
- **WHEN** o usuário lista os produtos sem busca
- **THEN** "Camiseta azul M" vem antes de "Meia branca"

#### Scenario: Listagem padrão
- **GIVEN** existem os produtos ativos "CAM-AZ-M" e "CAM-AZ-G" e o produto inativo "CAL-PT-40"
- **WHEN** o usuário lista os produtos sem filtros
- **THEN** o sistema retorna "CAM-AZ-M" e "CAM-AZ-G"
- **AND** não retorna "CAL-PT-40"

#### Scenario: Listagem incluindo inativos
- **GIVEN** existem os produtos ativos "CAM-AZ-M" e "CAM-AZ-G" e o produto inativo "CAL-PT-40"
- **WHEN** o usuário lista os produtos pedindo para incluir os inativos
- **THEN** o sistema retorna os três produtos, cada um com seu campo ativo

### Requirement: Buscar produtos
A listagem DEVE aceitar um termo de busca único que encontra produtos por parte do SKU ou por palavras do nome. No nome, a busca DEVE ignorar acentos e maiúsculas, reconhecer variações da mesma palavra (plural, por exemplo), aceitar palavras incompletas e exigir que todas as palavras digitadas casem. Com busca, o resultado DEVE vir ordenado por relevância.

#### Scenario: Parte do SKU
- **GIVEN** existe o produto com sku "CAM-AZ-M"
- **WHEN** o usuário busca por "az-m"
- **THEN** o produto "CAM-AZ-M" é retornado

#### Scenario: Palavra incompleta no nome
- **GIVEN** existe o produto "Camiseta azul M"
- **WHEN** o usuário busca por "camis"
- **THEN** o produto "Camiseta azul M" é retornado

#### Scenario: Variação da palavra
- **GIVEN** existe o produto "Camiseta azul M"
- **WHEN** o usuário busca por "camisetas"
- **THEN** o produto "Camiseta azul M" é retornado

#### Scenario: Sem acento
- **GIVEN** existe o produto "Camiseta básica"
- **WHEN** o usuário busca por "basica"
- **THEN** o produto "Camiseta básica" é retornado

#### Scenario: Palavras fora de ordem
- **GIVEN** existe o produto "Camiseta azul M"
- **WHEN** o usuário busca por "azul camiseta"
- **THEN** o produto "Camiseta azul M" é retornado

#### Scenario: Todas as palavras precisam casar
- **GIVEN** existe o produto "Camiseta azul M" e nenhum produto verde
- **WHEN** o usuário busca por "camiseta verde"
- **THEN** a lista retornada é vazia

#### Scenario: Caracteres especiais
- **WHEN** o usuário busca por "50% & off!"
- **THEN** o sistema responde 200 sem erro

#### Scenario: Nenhum resultado
- **WHEN** o usuário busca por um termo que não casa com nenhum produto
- **THEN** o sistema responde 200 com lista vazia

#### Scenario: Busca vazia
- **WHEN** o usuário envia o termo de busca vazio ou só com espaços
- **THEN** o sistema responde como a listagem sem busca

#### Scenario: Busca respeita a situação do produto
- **GIVEN** o produto "Camiseta azul M" está inativo
- **WHEN** o usuário busca por "camiseta" sem pedir para incluir os inativos
- **THEN** o produto não é retornado

### Requirement: Filtrar por categoria
A listagem DEVE aceitar um filtro de categoria por igualdade exata, sem diferenciar maiúsculas e minúsculas, combinável com a busca e com a opção de incluir os inativos.

#### Scenario: Filtro sem diferenciar caixa
- **GIVEN** existem produtos da categoria "Camisetas"
- **WHEN** o usuário filtra pela categoria "camisetas"
- **THEN** os produtos da categoria "Camisetas" são retornados

#### Scenario: Filtro não é parcial
- **GIVEN** existem produtos da categoria "Camisetas"
- **WHEN** o usuário filtra pela categoria "Camis"
- **THEN** a lista retornada é vazia

#### Scenario: Busca e categoria combinadas
- **GIVEN** existem "Camiseta azul M" na categoria "Camisetas" e "Bermuda azul" na categoria "Bermudas"
- **WHEN** o usuário busca por "azul" filtrando pela categoria "Camisetas"
- **THEN** só "Camiseta azul M" é retornado

### Requirement: Listar categorias
O sistema DEVE listar as categorias existentes entre todos os produtos (ativos e inativos), sem repetição e sem diferenciar maiúsculas e minúsculas, em ordem alfabética, com filtro opcional por parte do nome.

#### Scenario: Sem repetição
- **GIVEN** existem produtos nas categorias "Camisetas" e "camisetas"
- **WHEN** o usuário lista as categorias
- **THEN** a categoria aparece uma única vez

#### Scenario: Filtro por parte do nome
- **GIVEN** existem as categorias "Camisas sociais", "Camisetas" e "Bermudas"
- **WHEN** o usuário lista as categorias filtrando por "cami"
- **THEN** o sistema retorna "Camisas sociais" e "Camisetas", nessa ordem

#### Scenario: Produto sem categoria
- **GIVEN** existe um produto sem categoria
- **WHEN** o usuário lista as categorias
- **THEN** nenhum item vazio aparece na lista

### Requirement: Consultar produto
O sistema DEVE retornar os dados completos de um produto (inclusive saldo e situação), esteja ele ativo ou inativo.

#### Scenario: Consulta de produto existente
- **GIVEN** existe o produto inativo "CAL-PT-40"
- **WHEN** o usuário consulta esse produto
- **THEN** o sistema responde 200 com sku, nome, categoria, preco_custo, estoque_minimo, saldo e ativo

#### Scenario: Consulta de produto inexistente
- **WHEN** o usuário consulta um produto que não existe
- **THEN** o sistema responde 404
