<?php

namespace Tests\Feature\Pagamentos;

use App\Enums\MetodoPagamento;
use App\Gateway\GatewayPagamento;
use App\Gateway\ResultadoCobranca;
use App\Models\Pagamento;
use Illuminate\Foundation\Testing\DatabaseTruncation;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\RequiresPhpExtension;
use Tests\TestCase;
use Throwable;

/**
 * Fase 5: requisições com a MESMA chave chegando AO MESMO TEMPO, em processos separados.
 *
 * Os outros testes mandam uma requisição depois da outra; aqui elas disputam de verdade o
 * INSERT ... ON CONFLICT DO NOTHING no PostgreSQL, cada uma com a sua conexão.
 *
 * Por que não usa RefreshDatabase: ele roda o teste dentro de uma transação que nunca é
 * confirmada, e os processos filhos (outras conexões) não enxergariam nada. Aqui o banco é
 * limpo de verdade (TRUNCATE) antes e depois.
 */
#[RequiresPhpExtension('pcntl')]
#[RequiresPhpExtension('posix')]
class ConcorrenciaPagamentoTest extends TestCase
{
    use DatabaseTruncation;

    private const PROCESSOS = 10;

    /** Quanto o gateway "demora" para responder: alarga a janela em que as requisições se cruzam. */
    private const LATENCIA_GATEWAY_MS = 300;

    private string $pasta;

    protected function setUp(): void
    {
        parent::setUp();

        // Pasta temporária onde os processos deixam os resultados (memória não é compartilhada).
        $this->pasta = sys_get_temp_dir().'/concorrencia-'.Str::random(8);
        File::ensureDirectoryExists($this->pasta);

        // O DatabaseTruncation limpa ANTES de cada teste; limpamos também DEPOIS, para não
        // deixar linhas para os testes com RefreshDatabase que rodam em seguida.
        $this->beforeApplicationDestroyed(function () {
            DB::statement('TRUNCATE requisicoes_idempotentes, pagamentos, estornos CASCADE');
            File::deleteDirectory($this->pasta);
        });
    }

    public function test_mesma_chave_ao_mesmo_tempo_gera_uma_cobranca_so(): void
    {
        $chave = (string) Str::uuid();
        $corpo = ['pedido_id' => 'PED-2001', 'valor_centavos' => 15990, 'metodo' => 'PIX'];
        $this->usarGatewayLentoQueAnotaAsChamadas();

        $respostas = $this->dispararEmParalelo(
            fn () => $this->postJson('/api/pagamentos', $corpo, ['Idempotency-Key' => $chave])
        );

        // O que importa: o gateway foi chamado UMA vez (cobrar duas vezes = chamar o gateway duas vezes).
        $this->assertSame(1, $this->chamadasAoGateway(), 'O gateway foi chamado mais de uma vez: cobrança duplicada!');
        $this->assertSame(1, Pagamento::where('chave_idempotente', $chave)->count());

        // Exatamente uma requisição processou de verdade...
        $processadas = array_filter($respostas, fn ($r) => $r['status'] === 201 && ! $r['replay']);
        $this->assertCount(1, $processadas, 'Esperava exatamente um 201 processado: '.json_encode($respostas));

        // ...e as outras receberam 409 (a 1ª ainda estava rodando) ou a resposta repetida.
        foreach ($respostas as $r) {
            $this->assertTrue(
                in_array($r['status'], [201, 409], true),
                'Status inesperado: '.json_encode($r),
            );
        }

        // Garante que a corrida ACONTECEU: se todas tivessem chegado uma depois da outra, não
        // haveria nenhum 409 e o teste não estaria provando nada sobre concorrência.
        $this->assertContains(409, array_column($respostas, 'status'), 'As requisições não se cruzaram.');
    }

    // ---------- helpers ----------

    /**
     * Cria PROCESSOS filhos (pcntl_fork), solta todos no mesmo instante e devolve
     * o status HTTP de cada um.
     *
     * @return list<array{status: int, replay: bool}>
     */
    private function dispararEmParalelo(callable $requisicao): array
    {
        // A conexão com o banco é um socket: depois do fork, pai e filhos teriam o MESMO.
        // Se um filho a fechasse, ela cairia para todos. Então o pai desconecta antes, e cada
        // processo abre a sua (o Laravel reconecta sozinho na próxima consulta).
        DB::disconnect();

        // Horário de largada: todos esperam até aqui, para disparar juntos (e não um atrás do
        // outro por causa do tempo de criar cada processo).
        $largada = microtime(true) + 0.5;
        $filhos = [];

        for ($i = 0; $i < self::PROCESSOS; $i++) {
            $pid = pcntl_fork();
            $this->assertNotSame(-1, $pid, 'Não foi possível criar o processo filho.');

            if ($pid === 0) {
                // ---- processo FILHO ----
                time_sleep_until($largada);
                try {
                    $resposta = $requisicao();
                    $resultado = [
                        'status' => $resposta->getStatusCode(),
                        'replay' => $resposta->headers->get('Idempotent-Replayed') === 'true',
                    ];
                } catch (Throwable $e) {
                    $resultado = ['status' => 0, 'replay' => false, 'erro' => $e->getMessage()];
                }
                file_put_contents("{$this->pasta}/resposta-{$i}.json", json_encode($resultado));
                DB::disconnect();
                // Morre na hora: um exit() normal rodaria os encerramentos do PHPUnit dentro do filho.
                posix_kill(posix_getpid(), SIGKILL);
            }

            $filhos[] = $pid; // ---- processo PAI: segue criando os outros ----
        }

        foreach ($filhos as $pid) {
            pcntl_waitpid($pid, $status);
        }

        $respostas = [];
        for ($i = 0; $i < self::PROCESSOS; $i++) {
            $arquivo = "{$this->pasta}/resposta-{$i}.json";
            $this->assertFileExists($arquivo, "O processo {$i} não deixou resultado.");
            $respostas[] = json_decode(file_get_contents($arquivo), true);
        }

        return $respostas;
    }

    /**
     * Gateway de teste: espera um pouco (como um gateway real pela rede) e anota cada chamada
     * num arquivo. É o arquivo que conta as chamadas, porque cada processo tem a sua memória.
     */
    private function usarGatewayLentoQueAnotaAsChamadas(): void
    {
        $arquivo = "{$this->pasta}/chamadas-gateway.log";

        $this->app->instance(GatewayPagamento::class, new class($arquivo, self::LATENCIA_GATEWAY_MS) implements GatewayPagamento
        {
            public function __construct(private string $arquivo, private int $latenciaMs) {}

            public function cobrar(string $chave, int $valorCentavos, MetodoPagamento $metodo): ResultadoCobranca
            {
                file_put_contents($this->arquivo, getmypid().PHP_EOL, FILE_APPEND | LOCK_EX);
                usleep($this->latenciaMs * 1000);

                return ResultadoCobranca::aprovado('TX-'.Str::upper(Str::random(12)));
            }
        });
    }

    private function chamadasAoGateway(): int
    {
        $arquivo = "{$this->pasta}/chamadas-gateway.log";

        return is_file($arquivo) ? count(file($arquivo, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES)) : 0;
    }
}
