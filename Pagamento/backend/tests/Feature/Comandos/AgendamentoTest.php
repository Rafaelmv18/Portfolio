<?php

namespace Tests\Feature\Comandos;

use Illuminate\Console\Scheduling\Event;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Contracts\Console\Kernel;
use Tests\TestCase;

/**
 * A limpeza das chaves expiradas precisa estar AGENDADA (routes/console.php); quem executa é o
 * serviço `scheduler` do docker-compose (php artisan schedule:work).
 */
class AgendamentoTest extends TestCase
{
    public function test_limpeza_das_chaves_expiradas_roda_de_hora_em_hora_sem_sobreposicao(): void
    {
        $evento = $this->eventoAgendado('idempotencia:limpar-expiradas');

        $this->assertNotNull($evento, 'O comando idempotencia:limpar-expiradas não está agendado.');
        $this->assertSame('0 * * * *', $evento->expression); // todo minuto 0 de cada hora
        // Se uma limpeza demorar mais de 1h, a próxima não começa por cima dela.
        $this->assertTrue($evento->withoutOverlapping);
    }

    private function eventoAgendado(string $comando): ?Event
    {
        $this->app->make(Kernel::class)->bootstrap(); // carrega routes/console.php

        return collect($this->app->make(Schedule::class)->events())
            ->first(fn (Event $evento) => str_contains((string) $evento->command, $comando));
    }
}
