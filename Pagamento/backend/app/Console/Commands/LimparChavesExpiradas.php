<?php

namespace App\Console\Commands;

use App\Models\RequisicaoIdempotente;
use Illuminate\Console\Command;

/**
 * Apaga as Idempotency-Keys cujo `expira_em` já passou (24h depois de criadas).
 *
 * A chave só serve para responder retries dentro dessa janela. Depois disso, guardá-la só faz a
 * tabela crescer para sempre. O pagamento NÃO é afetado: ele guarda o valor da chave e não tem FK
 * para esta tabela. Se a mesma chave voltar depois, o ProcessarPagamento a reconhece pelo pagamento.
 *
 * Também apaga chaves expiradas ainda em PROCESSANDO: com mais de 24h, estão mortas há muito tempo
 * (o limite para considerar uma chave travada é de 5 minutos).
 */
class LimparChavesExpiradas extends Command
{
    protected $signature = 'idempotencia:limpar-expiradas';

    protected $description = 'Apaga as Idempotency-Keys expiradas (expira_em no passado)';

    public function handle(): int
    {
        // Um único DELETE no banco (usa o índice em expira_em), sem carregar as linhas no PHP.
        $apagadas = RequisicaoIdempotente::where('expira_em', '<', now())->delete();

        $this->info("{$apagadas} chave(s) expirada(s) apagada(s).");

        return self::SUCCESS;
    }
}
