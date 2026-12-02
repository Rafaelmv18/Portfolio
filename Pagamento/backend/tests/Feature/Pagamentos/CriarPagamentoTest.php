<?php

namespace Tests\Feature\Pagamentos;

use App\Enums\MetodoPagamento;
use App\Enums\StatusPagamento;
use App\Gateway\GatewayFake;
use App\Gateway\GatewayPagamento;
use App\Gateway\ResultadoCobranca;
use App\Models\Pagamento;
use App\Models\RequisicaoIdempotente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

/**
 * POST /api/pagamentos — cresce um teste por vez, na ordem do CHECKLIST (Fase 2).
 */
class CriarPagamentoTest extends TestCase
{
    use RefreshDatabase;

    private const CORPO = [
        'pedido_id' => 'PED-1001',
        'valor_centavos' => 15990,
        'metodo' => 'PIX',
    ];

    // ---------- a chave é obrigatória ----------

    public function test_sem_idempotency_key_responde_400(): void
    {
        $resposta = $this->postJson('/api/pagamentos', self::CORPO);

        $resposta->assertStatus(400)
            ->assertExactJson([
                'codigo' => 'CHAVE_AUSENTE',
                'erro' => 'O header Idempotency-Key é obrigatório.',
            ]);
        $this->assertNadaFoiProcessado();
    }

    public function test_idempotency_key_que_nao_e_uuid_responde_400(): void
    {
        $resposta = $this->postJson('/api/pagamentos', self::CORPO, [
            'Idempotency-Key' => 'abc123',
        ]);

        $resposta->assertStatus(400)
            ->assertExactJson([
                'codigo' => 'CHAVE_INVALIDA',
                'erro' => 'O header Idempotency-Key precisa ser um UUID.',
            ]);
        $this->assertNadaFoiProcessado();
    }

    // ---------- primeiro pagamento aprovado ----------

    public function test_primeiro_pagamento_aprovado_responde_201(): void
    {
        $chave = (string) Str::uuid();

        $resposta = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        $resposta->assertStatus(201)
            ->assertJson([
                'pedido_id' => 'PED-1001',
                'valor_centavos' => 15990,
                'metodo' => 'PIX',
                'status' => 'APROVADO',
            ]);
        $this->assertTrue(Str::isUuid($resposta->json('id')));
        $this->assertStringStartsWith('TX-', $resposta->json('gateway_transacao_id'));

        // A chave foi registrada e o pagamento está ligado a ela.
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave]);
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertDatabaseHas('pagamentos', [
            'id' => $resposta->json('id'),
            'chave_idempotente' => $chave,
            'status' => 'APROVADO',
        ]);
        $this->assertSame(1, $this->gateway()->totalDeCobrancas());
    }

    // ---------- repetição devolve a resposta guardada ----------

    public function test_mesma_chave_e_mesmo_corpo_devolve_a_mesma_resposta_sem_cobrar_de_novo(): void
    {
        $chave = (string) Str::uuid();

        $primeira = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);
        $repetida = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        $primeira->assertStatus(201)->assertHeaderMissing('Idempotent-Replayed');
        $repetida->assertStatus(201)->assertHeader('Idempotent-Replayed', 'true');
        $this->assertSame($primeira->getContent(), $repetida->getContent(), 'resposta idêntica');

        // Uma cobrança e um pagamento só: a repetição nem chegou ao controller.
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertSame(1, $this->gateway()->totalDeChamadas());

        // A chave terminou CONCLUIDO, com a resposta guardada.
        $this->assertDatabaseHas('requisicoes_idempotentes', [
            'chave' => $chave,
            'status' => 'CONCLUIDO',
            'resposta_http' => 201,
        ]);
    }

    // ---------- mesma chave com outro corpo ----------

    public function test_mesma_chave_com_outro_corpo_responde_422_e_registra_no_log(): void
    {
        Log::spy(); // "espião": registra as chamadas ao log para conferirmos depois
        $chave = (string) Str::uuid();

        $primeira = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);
        $outroCorpo = $this->postJson(
            '/api/pagamentos',
            [...self::CORPO, 'valor_centavos' => 9990],
            ['Idempotency-Key' => $chave],
        );

        // Para fora: só um código estável e uma mensagem neutra, sem detalhes internos.
        $outroCorpo->assertStatus(422)->assertExactJson([
            'codigo' => 'CHAVE_REUTILIZADA',
            'erro' => 'Requisição inválida para esta Idempotency-Key.',
        ]);

        // Para dentro: os detalhes ficam no log.
        Log::shouldHaveReceived('warning')->once()->withArgs(
            fn (string $mensagem, array $contexto) => $contexto['chave'] === $chave
                && $contexto['hash_original'] !== $contexto['hash_recebido']
        );

        // Nada foi cobrado de novo e a resposta original continua guardada.
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertSame(1, $this->gateway()->totalDeChamadas());
        $this->assertSame(
            $primeira->getContent(),
            RequisicaoIdempotente::find($chave)->getRawOriginal('resposta_corpo'),
        );
    }

    // ---------- gateway recusa ----------

    public function test_gateway_recusa_responde_402_e_o_retry_nao_chama_o_gateway(): void
    {
        $chave = (string) Str::uuid();
        $corpo = [...self::CORPO, 'valor_centavos' => 15902]; // final 02 → o fake recusa

        $primeira = $this->postJson('/api/pagamentos', $corpo, ['Idempotency-Key' => $chave]);

        $primeira->assertStatus(402)->assertJson([
            'codigo' => 'PAGAMENTO_RECUSADO',
            'erro' => 'Pagamento recusado.',
            'pagamento' => [
                'status' => 'RECUSADO',
                'motivo_recusa' => 'saldo insuficiente',
                'gateway_transacao_id' => null,
            ],
        ]);

        // A recusa também é gravada: é um registro real da tentativa.
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertDatabaseHas('pagamentos', ['chave_idempotente' => $chave, 'status' => 'RECUSADO']);

        // Recusa é resultado DEFINITIVO: a chave termina FALHOU, com a resposta guardada.
        $this->assertDatabaseHas('requisicoes_idempotentes', [
            'chave' => $chave,
            'status' => 'FALHOU',
            'resposta_http' => 402,
        ]);

        // O retry recebe a mesma recusa, sem perguntar ao gateway de novo.
        $retry = $this->postJson('/api/pagamentos', $corpo, ['Idempotency-Key' => $chave]);

        $retry->assertStatus(402)->assertHeader('Idempotent-Replayed', 'true');
        $this->assertSame($primeira->getContent(), $retry->getContent());
        $this->assertSame(1, $this->gateway()->totalDeChamadas());
        $this->assertDatabaseCount('pagamentos', 1);
    }

    // ---------- gateway com timeout ----------

    public function test_timeout_no_gateway_responde_503_libera_a_chave_e_o_retry_aprova(): void
    {
        $chave = (string) Str::uuid();
        $corpo = [...self::CORPO, 'valor_centavos' => 15903]; // final 03 → o fake cobra, mas a resposta "se perde"

        $primeira = $this->postJson('/api/pagamentos', $corpo, ['Idempotency-Key' => $chave]);

        $primeira->assertStatus(503)
            ->assertHeader('Retry-After')
            ->assertExactJson([
                'codigo' => 'GATEWAY_INDISPONIVEL',
                'erro' => 'Serviço de pagamento indisponível. Tente novamente com a mesma Idempotency-Key.',
            ]);

        // Erro TEMPORÁRIO: nada fica gravado e a chave é liberada para o retry.
        $this->assertDatabaseCount('requisicoes_idempotentes', 0);
        $this->assertDatabaseCount('pagamentos', 0);

        // O cliente reenvia com a MESMA chave: passa de novo pelo controller e é aprovado.
        $retry = $this->postJson('/api/pagamentos', $corpo, ['Idempotency-Key' => $chave]);

        $retry->assertStatus(201)
            ->assertHeaderMissing('Idempotent-Replayed') // não é replay: foi processado agora
            ->assertJson(['status' => 'APROVADO', 'valor_centavos' => 15903]);

        // O gateway foi chamado 2 vezes, mas cobrou UMA só (ele também é idempotente pela chave).
        $this->assertSame(2, $this->gateway()->totalDeChamadas());
        $this->assertSame(1, $this->gateway()->totalDeCobrancas());
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave, 'status' => 'CONCLUIDO']);
    }

    public function test_erro_inesperado_responde_500_e_tambem_libera_a_chave(): void
    {
        // Um gateway "com bug": lança um erro que ninguém trata (não é o GatewayIndisponivel).
        $this->app->instance(GatewayPagamento::class, new class implements GatewayPagamento
        {
            public function cobrar(string $chave, int $valorCentavos, MetodoPagamento $metodo): ResultadoCobranca
            {
                throw new RuntimeException('bug inesperado');
            }
        });
        $chave = (string) Str::uuid();

        $primeira = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        // O Laravel transforma a exceção em 500, e o middleware trata QUALQUER 5xx como temporário:
        // a chave é apagada em vez de ficar presa em PROCESSANDO para sempre.
        // O 500 sai pelo handler genérico (bootstrap/app.php), sem a mensagem da exceção.
        $primeira->assertStatus(500)
            ->assertExactJson([
                'codigo' => 'ERRO_INTERNO',
                'erro' => 'Erro interno. Tente novamente mais tarde.',
            ]);
        $this->assertDatabaseCount('requisicoes_idempotentes', 0);
        $this->assertDatabaseCount('pagamentos', 0);

        // Corrigido o bug (volta o gateway normal), o retry com a MESMA chave funciona.
        $this->app->instance(GatewayPagamento::class, $this->app->make(GatewayFake::class));

        $retry = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        $retry->assertStatus(201)->assertJson(['status' => 'APROVADO']);
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave, 'status' => 'CONCLUIDO']);
    }

    // ---------- validação do corpo ----------

    /**
     * Cada caso: [corpo inválido, campo que deve aparecer em "campos", mensagem esperada].
     * As mensagens vão direto para a tela do usuário: em português e falando de reais, não de centavos.
     */
    public static function corposInvalidos(): array
    {
        return [
            'valor zero' => [[...self::CORPO, 'valor_centavos' => 0], 'valor_centavos', 'O valor deve ser de pelo menos R$ 0,01.'],
            'valor negativo' => [[...self::CORPO, 'valor_centavos' => -500], 'valor_centavos', 'O valor deve ser de pelo menos R$ 0,01.'],
            'valor que não é inteiro' => [[...self::CORPO, 'valor_centavos' => 'abc'], 'valor_centavos', 'O valor deve ser um número inteiro de centavos.'],
            'sem valor' => [array_diff_key(self::CORPO, ['valor_centavos' => true]), 'valor_centavos', 'O valor é obrigatório.'],
            'método desconhecido' => [[...self::CORPO, 'metodo' => 'DINHEIRO'], 'metodo', 'Escolha um método válido: PIX, cartão ou boleto.'],
            'sem pedido_id' => [array_diff_key(self::CORPO, ['pedido_id' => true]), 'pedido_id', 'Informe o pedido.'],
            'pedido_id longo demais' => [[...self::CORPO, 'pedido_id' => str_repeat('X', 51)], 'pedido_id', 'O pedido deve ter no máximo 50 caracteres.'],
        ];
    }

    #[DataProvider('corposInvalidos')]
    public function test_corpo_invalido_responde_422_sem_chamar_o_gateway(array $corpo, string $campo, string $mensagem): void
    {
        $chave = (string) Str::uuid();

        $resposta = $this->postJson('/api/pagamentos', $corpo, ['Idempotency-Key' => $chave]);

        $resposta->assertStatus(422)
            ->assertJson(['codigo' => 'DADOS_INVALIDOS', 'erro' => 'Dados inválidos.'])
            ->assertJsonPath("campos.{$campo}", [$mensagem]);

        // O mais importante: validar ANTES de cobrar. O gateway nem foi chamado.
        $this->assertSame(0, $this->gateway()->totalDeChamadas());
        $this->assertDatabaseCount('pagamentos', 0);

        // Corpo inválido é erro DEFINITIVO (repetir daria o mesmo erro): a chave termina FALHOU.
        $this->assertDatabaseHas('requisicoes_idempotentes', [
            'chave' => $chave,
            'status' => 'FALHOU',
            'resposta_http' => 422,
        ]);

        // E o retry recebe o MESMO 422 guardado, como replay.
        $retry = $this->postJson('/api/pagamentos', $corpo, ['Idempotency-Key' => $chave]);

        $retry->assertStatus(422)->assertHeader('Idempotent-Replayed', 'true');
        $this->assertSame($resposta->getContent(), $retry->getContent());
        $this->assertSame(0, $this->gateway()->totalDeChamadas());
    }

    // ---------- chave em PROCESSANDO ----------
    // Não dá para "matar o servidor" num teste: simulamos o ESTADO que ficaria no banco,
    // gravando a chave direto como PROCESSANDO (com o mesmo hash do corpo que vamos enviar).

    public function test_chave_em_processamento_recente_responde_409_sem_chamar_o_gateway(): void
    {
        $chave = $this->chaveEmProcessamento(self::CORPO); // a 1ª requisição "ainda está rodando"

        $resposta = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        $resposta->assertStatus(409)
            ->assertHeader('Retry-After')
            ->assertExactJson([
                'codigo' => 'EM_PROCESSAMENTO',
                'erro' => 'Requisição em processamento. Tente novamente em instantes.',
            ]);

        // Não processa de novo: seriam dois processos cobrando ao mesmo tempo.
        $this->assertSame(0, $this->gateway()->totalDeChamadas());
        $this->assertDatabaseCount('pagamentos', 0);
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave, 'status' => 'PROCESSANDO']);
    }

    public function test_corpo_diferente_com_chave_em_processamento_responde_422_e_nao_409(): void
    {
        // A comparação do corpo vem ANTES do status: chave reaproveitada é erro, esteja como estiver.
        $chave = $this->chaveEmProcessamento(self::CORPO);

        $resposta = $this->postJson(
            '/api/pagamentos',
            [...self::CORPO, 'valor_centavos' => 9990],
            ['Idempotency-Key' => $chave],
        );

        $resposta->assertStatus(422)->assertJson(['codigo' => 'CHAVE_REUTILIZADA']);
        $this->assertSame(0, $this->gateway()->totalDeChamadas());
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave, 'status' => 'PROCESSANDO']);
    }

    public function test_chave_travada_ha_mais_de_5_minutos_e_retomada_e_aprova(): void
    {
        $chave = $this->chaveEmProcessamento(self::CORPO);
        $this->travel(6)->minutes(); // o servidor "morreu" e ninguém liberou a chave

        $resposta = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        $resposta->assertStatus(201)
            ->assertHeaderMissing('Idempotent-Replayed') // foi processado agora
            ->assertJson(['status' => 'APROVADO']);
        $this->assertSame(1, $this->gateway()->totalDeCobrancas());
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave, 'status' => 'CONCLUIDO']);
    }

    public function test_chave_travada_com_pagamento_ja_gravado_devolve_o_mesmo_pagamento(): void
    {
        // O servidor morreu DEPOIS de gravar o pagamento e ANTES de atualizar a chave.
        $chave = $this->chaveEmProcessamento(self::CORPO);
        $existente = Pagamento::create([
            'chave_idempotente' => $chave,
            'pedido_id' => self::CORPO['pedido_id'],
            'valor_centavos' => self::CORPO['valor_centavos'],
            'metodo' => MetodoPagamento::Pix,
            'status' => StatusPagamento::Aprovado,
            'gateway_transacao_id' => 'TX-JAGRAVADO',
        ]);
        $this->travel(6)->minutes();

        $resposta = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        // Devolve o pagamento que já existia, em vez de estourar o UNIQUE da chave_idempotente.
        $resposta->assertStatus(201)->assertJson([
            'id' => $existente->id,
            'gateway_transacao_id' => 'TX-JAGRAVADO',
        ]);
        $this->assertSame(0, $this->gateway()->totalDeChamadas());
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave, 'status' => 'CONCLUIDO']);
    }

    public function test_chave_liberada_no_meio_da_verificacao_responde_409_e_nao_500(): void
    {
        // Corrida rara: o INSERT ... ON CONFLICT viu a chave (0 inseridas), mas ANTES do find()
        // a outra requisição teve um 5xx e apagou a chave. O find() volta vazio.
        $chave = $this->chaveEmProcessamento(self::CORPO);

        // DB::listen roda DEPOIS de cada consulta: logo após o INSERT, apagamos a chave,
        // como se a outra requisição tivesse liberado ela exatamente nesse instante.
        DB::listen(function ($consulta) use ($chave) {
            if (str_starts_with($consulta->sql, 'insert into "requisicoes_idempotentes"')) {
                DB::table('requisicoes_idempotentes')->where('chave', $chave)->delete();
            }
        });

        $resposta = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        // Não sabemos como a outra terminou, mas a chave está livre: o cliente pode tentar de novo.
        $resposta->assertStatus(409)
            ->assertHeader('Retry-After')
            ->assertExactJson([
                'codigo' => 'EM_PROCESSAMENTO',
                'erro' => 'Requisição em processamento. Tente novamente em instantes.',
            ]);
        $this->assertSame(0, $this->gateway()->totalDeChamadas());
        $this->assertDatabaseCount('pagamentos', 0);
    }

    // ---------- depois que a limpeza apagou a chave (expirada) ----------
    // O middleware não conhece mais a chave nem o hash do corpo. Quem protege agora é o
    // ProcessarPagamento, comparando com o pagamento que ficou gravado com essa chave.

    public function test_chave_apagada_pela_limpeza_e_mesmo_corpo_devolve_o_mesmo_pagamento_sem_cobrar(): void
    {
        $chave = (string) Str::uuid();
        $primeira = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);
        $this->apagarChaveComoALimpeza($chave);

        $retry = $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);

        $retry->assertStatus(201)->assertJson(['id' => $primeira->json('id'), 'status' => 'APROVADO']);
        $this->assertSame(1, $this->gateway()->totalDeChamadas()); // só a primeira foi ao gateway
        $this->assertDatabaseCount('pagamentos', 1);
    }

    #[DataProvider('corposDiferentes')]
    public function test_chave_apagada_pela_limpeza_com_outro_corpo_responde_422_sem_chamar_o_gateway(
        array $outroCorpo,
        string $campo,
    ): void {
        $chave = (string) Str::uuid();
        $this->postJson('/api/pagamentos', self::CORPO, ['Idempotency-Key' => $chave]);
        $this->apagarChaveComoALimpeza($chave);
        Log::spy();

        $resposta = $this->postJson('/api/pagamentos', $outroCorpo, ['Idempotency-Key' => $chave]);

        // A MESMA resposta que o middleware dá nas primeiras 24h: o comportamento não muda
        // só porque a chave expirou.
        $resposta->assertStatus(422)
            ->assertExactJson([
                'codigo' => 'CHAVE_REUTILIZADA',
                'erro' => 'Requisição inválida para esta Idempotency-Key.',
            ]);
        $this->assertSame(1, $this->gateway()->totalDeChamadas());
        $this->assertDatabaseCount('pagamentos', 1);
        $this->assertDatabaseHas('requisicoes_idempotentes', ['chave' => $chave, 'status' => 'FALHOU']);

        // Para dentro (log): qual chave e QUAL campo mudou.
        Log::shouldHaveReceived('warning')->once()->withArgs(
            fn (string $mensagem, array $contexto) => $contexto['chave'] === $chave
                && $contexto['campos_diferentes'] === [$campo],
        );
    }

    public static function corposDiferentes(): array
    {
        return [
            'outro pedido' => [array_merge(self::CORPO, ['pedido_id' => 'PED-2002']), 'pedido_id'],
            'outro valor' => [array_merge(self::CORPO, ['valor_centavos' => 999]), 'valor_centavos'],
            'outro método' => [array_merge(self::CORPO, ['metodo' => 'CARTAO']), 'metodo'],
        ];
    }

    // ---------- ajudantes ----------

    /** Faz o que o comando de limpeza fará com uma chave expirada: apaga a linha dela. */
    private function apagarChaveComoALimpeza(string $chave): void
    {
        DB::table('requisicoes_idempotentes')->where('chave', $chave)->delete();
    }

    /** Grava uma chave PROCESSANDO "agora", como se uma requisição com esse corpo tivesse começado. */
    private function chaveEmProcessamento(array $corpo): string
    {
        $chave = (string) Str::uuid();

        DB::table('requisicoes_idempotentes')->insert([
            'chave' => $chave,
            'endpoint' => 'POST /api/pagamentos',
            'hash_corpo' => hash('sha256', json_encode($corpo)), // o mesmo corpo que o postJson envia
            'status' => 'PROCESSANDO',
            'atualizado_em' => now(),
        ]);

        return $chave;
    }

    private function gateway(): GatewayFake
    {
        return $this->app->make(GatewayPagamento::class);
    }

    /** Uma requisição recusada na entrada não pode deixar rastro nem cobrar nada. */
    private function assertNadaFoiProcessado(): void
    {
        $this->assertDatabaseCount('requisicoes_idempotentes', 0);
        $this->assertDatabaseCount('pagamentos', 0);
        $this->assertSame(0, $this->gateway()->totalDeChamadas());
    }
}
