<?php

namespace Tests\Feature\Comandos;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * idempotencia:limpar-expiradas — apaga as chaves cujo `expira_em` já passou.
 * A chave só serve para responder retries dentro da janela de 24h; depois disso é peso morto.
 */
class LimparChavesExpiradasTest extends TestCase
{
    use RefreshDatabase;

    public function test_apaga_so_as_chaves_expiradas(): void
    {
        $expirada1 = $this->criarChave(expiraEm: now()->subHour());
        $expirada2 = $this->criarChave(expiraEm: now()->subDays(3));
        $valida = $this->criarChave(expiraEm: now()->addHour());

        $this->artisan('idempotencia:limpar-expiradas')
            ->expectsOutput('2 chave(s) expirada(s) apagada(s).')
            ->assertExitCode(0);

        $this->assertDatabaseMissing('requisicoes_idempotentes', ['chave' => $expirada1]);
        $this->assertDatabaseMissing('requisicoes_idempotentes', ['chave' => $expirada2]);
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $valida]);
    }

    public function test_apaga_a_chave_expirada_mas_mantem_o_pagamento_que_ela_criou(): void
    {
        $chave = $this->criarChave(expiraEm: now()->subHour());
        DB::table('pagamentos')->insert([
            'id' => $pagamentoId = (string) Str::uuid(),
            'chave_idempotente' => $chave,
            'pedido_id' => 'PED-1001',
            'valor_centavos' => 15990,
            'metodo' => 'PIX',
            'status' => 'APROVADO',
        ]);

        $this->artisan('idempotencia:limpar-expiradas')->assertExitCode(0);

        $this->assertDatabaseMissing('requisicoes_idempotentes', ['chave' => $chave]);
        $this->assertDatabaseHas('pagamentos', ['id' => $pagamentoId, 'chave_idempotente' => $chave]);
    }

    public function test_sem_chaves_expiradas_nao_apaga_nada_e_nao_da_erro(): void
    {
        $valida = $this->criarChave(expiraEm: now()->addHour());

        $this->artisan('idempotencia:limpar-expiradas')
            ->expectsOutput('0 chave(s) expirada(s) apagada(s).')
            ->assertExitCode(0);

        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $valida]);
    }

    private function criarChave(\DateTimeInterface $expiraEm): string
    {
        $chave = (string) Str::uuid();

        DB::table('requisicoes_idempotentes')->insert([
            'chave' => $chave,
            'endpoint' => 'POST /api/pagamentos',
            'hash_corpo' => hash('sha256', '{}'),
            'status' => 'CONCLUIDO',
            'expira_em' => $expiraEm,
        ]);

        return $chave;
    }
}
