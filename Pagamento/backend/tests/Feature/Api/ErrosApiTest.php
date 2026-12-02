<?php

namespace Tests\Feature\Api;

use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Route;
use RuntimeException;
use Tests\TestCase;

/**
 * Regra genérica de erros da API: QUALQUER erro sai no formato `codigo` + `erro`,
 * sem expor detalhes internos (rotas, métodos aceitos, mensagem da exceção, stack trace).
 * Os detalhes ficam só no log.
 *
 * As rotas /api/teste/* existem só aqui dentro, para provocar cada tipo de erro.
 */
class ErrosApiTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        Route::get('/api/teste/excecao', fn () => throw new RuntimeException('segredo interno'));
        Route::get('/api/teste/429', fn () => abort(429, 'detalhe interno', ['Retry-After' => '30']));
        Route::get('/api/teste/403', fn () => abort(403, 'detalhe interno'));
    }

    public function test_metodo_nao_permitido_responde_405_sem_revelar_os_metodos_aceitos(): void
    {
        // A rota /api/pagamentos existe (GET e POST), mas não aceita DELETE.
        $resposta = $this->deleteJson('/api/pagamentos');

        $resposta->assertStatus(405)
            ->assertExactJson([
                'codigo' => 'METODO_NAO_PERMITIDO',
                'erro' => 'Método não permitido.',
            ])
            ->assertHeaderMissing('Allow'); // o padrão do Laravel listaria "GET, HEAD, POST"
    }

    public function test_excecao_inesperada_responde_500_sem_detalhes_mesmo_com_debug_ligado(): void
    {
        config(['app.debug' => true]); // o pior caso: em debug o Laravel mostraria mensagem e trace
        Exceptions::fake();

        $resposta = $this->getJson('/api/teste/excecao');

        $resposta->assertStatus(500)
            ->assertExactJson([
                'codigo' => 'ERRO_INTERNO',
                'erro' => 'Erro interno. Tente novamente mais tarde.',
            ]);
        $this->assertStringNotContainsString('segredo interno', $resposta->getContent());

        // Para fora, nada; para dentro, a exceção continua sendo registrada (vai para o log).
        Exceptions::assertReported(fn (RuntimeException $e) => $e->getMessage() === 'segredo interno');
    }

    public function test_muitas_requisicoes_responde_429_e_mantem_o_retry_after(): void
    {
        $resposta = $this->getJson('/api/teste/429');

        $resposta->assertStatus(429)
            ->assertExactJson([
                'codigo' => 'MUITAS_REQUISICOES',
                'erro' => 'Muitas requisições. Tente novamente mais tarde.',
            ])
            ->assertHeader('Retry-After', '30'); // o cliente precisa saber quando tentar de novo
    }

    public function test_qualquer_outro_4xx_responde_requisicao_invalida_com_o_mesmo_status(): void
    {
        $resposta = $this->getJson('/api/teste/403');

        $resposta->assertStatus(403)
            ->assertExactJson([
                'codigo' => 'REQUISICAO_INVALIDA',
                'erro' => 'Requisição inválida.',
            ]);
    }
}
