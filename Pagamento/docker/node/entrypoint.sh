#!/bin/sh
set -e

# Prepara o projeto na primeira execução, para qualquer pessoa rodar só com `docker compose up`.
[ -d node_modules ] || npm install --no-fund --no-audit

exec "$@"
