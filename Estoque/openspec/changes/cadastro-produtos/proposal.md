# Proposta: Cadastro de Produtos

## Por quê

O sistema de estoque precisa de um cadastro de produtos antes de qualquer outra coisa. Ele é a base das movimentações de entrada e saída, do controle de concorrência sobre o saldo e do dashboard de apoio à decisão (mais vendidos, produtos parados, hora de comprar). Esta é a primeira fatia do projeto, e o projeto ainda não tem código. Por isso a mudança também monta a estrutura inicial (Laravel + PostgreSQL em Docker).

## O que muda

- Estrutura inicial do backend: projeto Laravel com PostgreSQL rodando em Docker e suíte de testes funcionando.
- API REST de produtos com os campos `sku`, `nome`, `categoria`, `preco_custo`, `estoque_minimo`, `saldo` e `ativo`.
- Cadastro de produto: o `sku` é informado pelo usuário, é obrigatório e único. O saldo começa em 0.
- Edição de produto: só `nome`, `categoria`, `preco_custo` e `estoque_minimo` podem ser editados. O `sku` não pode ser alterado e o `saldo` nunca é editado diretamente.
- Validação: `preco_custo` e `estoque_minimo` não podem ser negativos.
- Desativação e reativação: o produto nunca é excluído. Desativar tira o produto das listagens padrão e preserva o histórico e o saldo. Desativar é permitido mesmo com saldo maior que zero, e reativar devolve o produto ao estado ativo com o saldo que tinha.
- Consulta: listagem de produtos (por padrão só os ativos, ordenados por nome, com opção de incluir os inativos) e detalhe de um produto.
- Busca geral num único campo: encontra produtos por parte do SKU ou por palavras do nome. No nome, ignora acentos, reconhece plural e variações e aceita palavras incompletas. O resultado vem ordenado por relevância.
- Filtro de categoria, separado da busca e combinável com ela, mais uma listagem das categorias existentes (sem repetição, filtrável por parte do nome) para alimentar um select com digitação no frontend.
- Categoria normalizada: gravada sem espaços nas pontas e comparada sem diferenciar maiúsculas e minúsculas.

## Capacidades

### Novas capacidades

- `produtos`: cadastro, edição, consulta, busca, filtro por categoria, desativação e reativação de produtos, além das regras de identidade (SKU) e da regra de que o saldo nunca é editado diretamente.

### Capacidades modificadas

Nenhuma (é a primeira capacidade do sistema).

## Fora do escopo

- **Movimentações de entrada e saída**: ficam para a próxima fatia. Ao fim desta, todo produto tem saldo 0 e não existe operação que altere o saldo.
- **Controle de concorrência sobre o saldo**: fatia própria, depois das movimentações.
- **Bloqueio de movimentações em produto inativo**: a regra fica decidida aqui ("produto inativo não aceita movimentação"), mas só é implementada junto com as movimentações.
- **Dashboard e previsão de reposição** pelo ritmo de saída.
- **Frontend React**.
- Vários depósitos, cadastro próprio de categorias (aqui a categoria é texto livre), fornecedor, foto, descrição, unidade de medida, código de barras e histórico de preços.
- Paginação da listagem.
- Busca tolerante a erro de digitação ("camizeta" achar "camiseta").
- Autenticação e controle de usuários.
- Exclusão definitiva de produtos.

## Impacto

- **Código novo**: `Estoque/backend` (Laravel), `Estoque/docker` (imagem PHP e PostgreSQL) e `Estoque/docker-compose.yml`, seguindo a mesma organização do projeto irmão `Pagamento`.
- **API**: novos endpoints em `/api/produtos` e `/api/categorias`.
- **Banco**: nova tabela `produtos`, extensão `unaccent` do PostgreSQL, uma configuração de busca textual em português sem acentos e índices para busca e categoria.
- **Dependências**: nenhuma além das do Laravel padrão (a extensão `unaccent` já vem com a imagem oficial do PostgreSQL).
