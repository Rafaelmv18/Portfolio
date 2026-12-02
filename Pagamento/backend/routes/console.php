<?php

use Illuminate\Support\Facades\Schedule;

// Apaga as Idempotency-Keys expiradas (24h). Quem executa os agendamentos é o serviço
// `scheduler` do docker-compose (php artisan schedule:work).
// withoutOverlapping: se uma limpeza demorar mais de 1h, a próxima não começa por cima dela.
Schedule::command('idempotencia:limpar-expiradas')->hourly()->withoutOverlapping();
