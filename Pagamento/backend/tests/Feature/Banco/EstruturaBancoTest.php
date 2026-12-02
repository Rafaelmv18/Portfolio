<?php

namespace Tests\Feature\Banco;

use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Garante que as regras mais importantes ficam no PRÓPRIO banco (PK, UNIQUE, CHECK),
 * e não só no código PHP. Assim nem um bug no código consegue gravar dado inválido.
 */
class EstruturaBancoTest extends TestCase
{
    use RefreshDatabase;

    // Códigos SQLSTATE do PostgreSQL. Exigir o código certo evita que o teste passe
    // por outro motivo (ex.: "tabela não existe" também é uma QueryException).
    private const VIOLA_UNIQUE = '23505';
    private const VIOLA_CHECK = '23514';

    // ---------- requisicoes_idempotentes ----------

    public function test_a_mesma_chave_nao_pode_ser_gravada_duas_vezes(): void
    {
        $chave = $this->criarRequisicao();

        $this->esperarViolacao(self::VIOLA_UNIQUE);
        $this->criarRequisicao(['chave' => $chave]);
    }

    public function test_requisicao_rejeita_status_desconhecido(): void
    {
        $this->esperarViolacao(self::VIOLA_CHECK);
        $this->criarRequisicao(['status' => 'QUALQUER']);
    }

    public function test_requisicao_preenche_datas_automaticamente(): void
    {
        $chave = $this->criarRequisicao();

        $requisicao = DB::table('requisicoes_idempotentes')->where('chave', $chave)->first();

        $this->assertNotNull($requisicao->criado_em);
        $this->assertNotNull($requisicao->atualizado_em);
        $this->assertNotNull($requisicao->expira_em);
    }

    public function test_expira_em_tem_indice_para_a_limpeza_nao_ler_a_tabela_inteira(): void
    {
        $indices = DB::table('pg_indexes')
            ->where('tablename', 'requisicoes_idempotentes')
            ->pluck('indexdef');

        $this->assertTrue(
            $indices->contains(fn (string $definicao) => str_ends_with($definicao, '(expira_em)')),
            'Nenhum índice só com a coluna expira_em. Índices: '.$indices->implode(' | '),
        );
    }

    // ---------- pagamentos ----------

    public function test_pagamento_rejeita_valor_zero_ou_negativo(): void
    {
        $this->esperarViolacao(self::VIOLA_CHECK);
        $this->criarPagamento(['valor_centavos' => 0]);
    }

    public function test_pagamento_rejeita_metodo_desconhecido(): void
    {
        $this->esperarViolacao(self::VIOLA_CHECK);
        $this->criarPagamento(['metodo' => 'CHEQUE']);
    }

    public function test_pagamento_rejeita_status_desconhecido(): void
    {
        $this->esperarViolacao(self::VIOLA_CHECK);
        $this->criarPagamento(['status' => 'QUALQUER']);
    }

    public function test_apagar_a_chave_expirada_nao_apaga_nem_bloqueia_o_pagamento(): void
    {
        // A chave é TEMPORÁRIA (24h, depois a limpeza apaga); o pagamento é PERMANENTE.
        // Por isso não há FK entre eles: ela impediria apagar a chave de um pagamento.
        $chave = $this->criarRequisicao();
        $pagamentoId = $this->criarPagamento(['chave_idempotente' => $chave]);

        DB::table('requisicoes_idempotentes')->where('chave', $chave)->delete();

        // O pagamento continua lá, e ainda sabemos qual chave o criou (rastreio).
        $this->assertDatabaseHas('pagamentos', ['id' => $pagamentoId, 'chave_idempotente' => $chave]);
    }

    public function test_uma_chave_gera_no_maximo_um_pagamento(): void
    {
        $chave = $this->criarRequisicao();
        $this->criarPagamento(['chave_idempotente' => $chave]);

        $this->esperarViolacao(self::VIOLA_UNIQUE);
        $this->criarPagamento(['chave_idempotente' => $chave]);
    }

    // ---------- ajudantes ----------

    private function esperarViolacao(string $sqlstate): void
    {
        $this->expectException(QueryException::class);
        $this->expectExceptionCode($sqlstate);
    }

    private function criarRequisicao(array $dados = []): string
    {
        $dados = array_merge([
            'chave' => (string) Str::uuid(),
            'endpoint' => 'POST /api/pagamentos',
            'hash_corpo' => hash('sha256', '{}'),
            'status' => 'PROCESSANDO',
        ], $dados);

        DB::table('requisicoes_idempotentes')->insert($dados);

        return $dados['chave'];
    }

    private function criarPagamento(array $dados = []): string
    {
        $dados = array_merge([
            'id' => (string) Str::uuid(),
            'chave_idempotente' => $dados['chave_idempotente'] ?? $this->criarRequisicao(),
            'pedido_id' => 'PED-1001',
            'valor_centavos' => 15990,
            'metodo' => 'CARTAO',
            'status' => 'APROVADO',
        ], $dados);

        DB::table('pagamentos')->insert($dados);

        return $dados['id'];
    }
}
