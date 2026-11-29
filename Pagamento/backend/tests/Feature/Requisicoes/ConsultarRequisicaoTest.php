<?php

namespace Tests\Feature\Requisicoes;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * GET /api/requisicoes/{chave}: em que pé está uma operação, SEM reenviá-la.
 * Útil quando o cliente perdeu a resposta ou recebeu 409.
 *
 * Responde 200 sempre que a chave existe, MESMO se o pagamento falhou: a pergunta é
 * "qual o estado da chave?", e essa consulta deu certo. O resultado do pagamento vem
 * DENTRO da resposta (resposta_http + resposta).
 */
class ConsultarRequisicaoTest extends TestCase
{
    use RefreshDatabase;

    private const CORPO = [
        'pedido_id' => 'PED-1001',
        'valor_centavos' => 15990,
        'metodo' => 'PIX',
    ];

    public function test_chave_concluida_devolve_a_resposta_guardada(): void
    {
        $chave = (string) Str::uuid();
        $pagamento = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        $resposta = $this->getJson("/api/requisicoes/{$chave}");

        $resposta->assertStatus(200)->assertExactJson([
            'chave' => $chave,
            'status' => 'CONCLUIDO',
            'resposta_http' => 201,
            'resposta' => $pagamento->json(), // o mesmo JSON que o POST devolveu
        ]);
    }

    public function test_chave_que_falhou_responde_200_com_a_recusa_dentro(): void
    {
        $chave = (string) Str::uuid();
        $recusa = $this->postJson(
            '/api/pagamentos',
            [...self::CORPO, 'valor_centavos' => 15902], // final 02 → recusado
            ['Idempotency-Key' => $chave],
        );

        $resposta = $this->getJson("/api/requisicoes/{$chave}");

        // 200: a CONSULTA deu certo. O 402 é do PAGAMENTO, e vem em resposta_http.
        $resposta->assertStatus(200)->assertExactJson([
            'chave' => $chave,
            'status' => 'FALHOU',
            'resposta_http' => 402,
            'resposta' => $recusa->json(),
        ]);
    }

    public function test_chave_em_processamento_ainda_nao_tem_resposta(): void
    {
        // Simula uma requisição que ainda está rodando.
        $chave = (string) Str::uuid();
        DB::table('requisicoes_idempotentes')->insert([
            'chave' => $chave,
            'endpoint' => 'POST /api/pagamentos',
            'hash_corpo' => hash('sha256', json_encode(self::CORPO)),
            'status' => 'PROCESSANDO',
        ]);

        $resposta = $this->getJson("/api/requisicoes/{$chave}");

        // Mesmo formato de sempre, com a resposta vazia: o cliente consulta de novo daqui a pouco.
        $resposta->assertStatus(200)->assertExactJson([
            'chave' => $chave,
            'status' => 'PROCESSANDO',
            'resposta_http' => null,
            'resposta' => null,
        ]);
    }

    public function test_chave_desconhecida_responde_404(): void
    {
        // A chave nunca chegou ao servidor → é seguro reenviar o pagamento com ela.
        $this->getJson('/api/requisicoes/'.Str::uuid())
            ->assertStatus(404)
            ->assertExactJson(['codigo' => 'NAO_ENCONTRADO', 'erro' => 'Recurso não encontrado.']);
    }

    public function test_chave_liberada_por_timeout_responde_404(): void
    {
        // Timeout no gateway → 503 e a chave é APAGADA. Para quem consulta, é como se nunca
        // tivesse chegado: o 404 diz "pode reenviar com a mesma chave".
        $chave = (string) Str::uuid();
        $this->postJson('/api/pagamentos', [...self::CORPO, 'valor_centavos' => 15903], ['Idempotency-Key' => $chave])
            ->assertStatus(503);

        $this->getJson("/api/requisicoes/{$chave}")->assertStatus(404);
    }

    public function test_chave_que_nao_e_uuid_responde_404_e_nao_500(): void
    {
        $this->getJson('/api/requisicoes/abc')
            ->assertStatus(404)
            ->assertJson(['codigo' => 'NAO_ENCONTRADO']);
    }
}
