<?php

namespace App\Services;

use RuntimeException;

/**
 * A Idempotency-Key já criou um pagamento, mas chegou de novo com OUTROS dados.
 * Não é retry: é a chave reaproveitada para outro pagamento (erro do cliente).
 */
class ChaveReutilizada extends RuntimeException
{
    /** @param list<string> $camposDiferentes quais campos não batem com o pagamento gravado */
    public function __construct(
        public readonly string $chave,
        public readonly array $camposDiferentes,
    ) {
        parent::__construct('Idempotency-Key reutilizada com outros dados');
    }
}
