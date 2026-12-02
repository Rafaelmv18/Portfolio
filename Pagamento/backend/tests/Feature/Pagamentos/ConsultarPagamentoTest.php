<?php

namespace Tests\Feature\Pagamentos;

use App\Gateway\GatewayFake;
use App\Gateway\GatewayPagamento;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Rotas de LEITURA (Fase 3). GET já é idempotente por natureza: ler 100 vezes não muda nada.
 * Por isso essas rotas NÃO passam pelo middleware de Idempotency-Key.
 */
class ConsultarPagamentoTest extends TestCase
{
    use RefreshDatabase;

    private const CORPO = [
        'pedido_id' => 'PED-1001',
        'valor_centavos' => 15990,
        'metodo' => 'PIX',
    ];

    // ---------- GET /api/pagamentos/{id} ----------

    public function test_consulta_pagamento_pelo_id_no_mesmo_formato_do_post(): void
    {
        $criado = $this->pagar(self::CORPO);

        $resposta = $this->getJson('/api/pagamentos/'.$criado->json('id'));

        // Exatamente o mesmo formato do POST.
        $resposta->assertStatus(200)->assertExactJson($criado->json());
    }

    public function test_pagamento_inexistente_responde_404(): void
    {
        $resposta = $this->getJson('/api/pagamentos/'.Str::uuid());

        $resposta->assertStatus(404)->assertExactJson([
            'codigo' => 'NAO_ENCONTRADO',
            'erro' => 'Recurso não encontrado.',
        ]);
    }

    public function test_id_que_nao_e_uuid_responde_404_e_nao_500(): void
    {
        // Sem cuidado, o PostgreSQL recusa comparar 'abc' com uma coluna uuid → 500.
        $resposta = $this->getJson('/api/pagamentos/abc');

        $resposta->assertStatus(404)->assertJson(['codigo' => 'NAO_ENCONTRADO']);
    }

    // ---------- GET /api/pagamentos?pedido_id=... ----------

    public function test_busca_por_pedido_traz_so_os_pagamentos_daquele_pedido_em_ordem(): void
    {
        // O relógio avança entre um e outro: a ordem não pode depender de dois registros no mesmo segundo.
        $recusado = $this->pagar([...self::CORPO, 'valor_centavos' => 15902]); // final 02 → recusado
        $this->travel(1)->minutes();
        $aprovado = $this->pagar(self::CORPO);
        $this->travel(1)->minutes();
        $this->pagar([...self::CORPO, 'pedido_id' => 'PED-2002']); // outro pedido: não pode aparecer

        $resposta = $this->getJson('/api/pagamentos?pedido_id=PED-1001');

        // A recusa também aparece: faz parte do histórico de tentativas do pedido.
        // Do mais antigo para o mais novo, cada item no mesmo formato do GET por id.
        $resposta->assertStatus(200)->assertExactJson([
            $recusado->json('pagamento'), // no 402, o pagamento vem dentro de "pagamento"
            $aprovado->json(),
        ]);
    }

    public function test_pedido_sem_pagamentos_responde_lista_vazia_e_nao_404(): void
    {
        // Busca sem resultado não é erro: a resposta certa é "nenhum".
        $this->getJson('/api/pagamentos?pedido_id=PED-NAO-EXISTE')
            ->assertStatus(200)
            ->assertExactJson([]);
    }

    public function test_busca_sem_pedido_id_responde_422(): void
    {
        // Obrigatório: ninguém lista TODOS os pagamentos de uma vez.
        $this->getJson('/api/pagamentos')
            ->assertStatus(422)
            ->assertJson(['codigo' => 'DADOS_INVALIDOS'])
            ->assertJsonPath('campos.pedido_id', ['Informe o pedido.']);
    }

    // ---------- leitura não passa pela idempotência ----------

    public function test_rotas_de_leitura_nao_exigem_idempotency_key_e_nao_gravam_nada(): void
    {
        $chave = (string) Str::uuid();
        $criado = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        // As três leituras, SEM o header Idempotency-Key (no POST, isso daria 400).
        $this->getJson('/api/pagamentos/'.$criado->json('id'))->assertStatus(200);
        $this->getJson('/api/pagamentos?pedido_id=PED-1001')->assertStatus(200);
        $this->getJson("/api/requisicoes/{$chave}")->assertStatus(200);

        // Ler não muda nada: só a chave do POST continua na tabela, e o gateway não foi chamado de novo.
        $this->assertDatabaseCount('requisicoes_idempotentes', 1);
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave]);
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertSame(1, $this->gateway()->totalDeChamadas());
    }

    // ---------- ajudantes ----------

    /** Cria um pagamento pelo caminho real (POST com Idempotency-Key). */
    private function pagar(array $corpo): \Illuminate\Testing\TestResponse
    {
        $resposta = $this->postJson('/api/pagamentos', $corpo, ['Idempotency-Key' => (string) Str::uuid()]);

        // Os dois resultados legítimos de um pagamento: aprovado (201) ou recusado (402).
        $this->assertContains($resposta->status(), [201, 402], 'o pagamento de preparo deveria ter sido processado');

        return $resposta;
    }

    private function gateway(): GatewayFake
    {
        return $this->app->make(GatewayPagamento::class);
    }
}
