<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        //
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );

        // Erro de validação na API no MESMO formato dos outros erros: `codigo` + `erro`,
        // mais `campos` (quais campos e por quê), que o frontend precisa para mostrar ao usuário.
        $exceptions->render(function (ValidationException $e, Request $request) {
            if ($request->is('api/*')) {
                return response()->json([
                    'codigo' => 'DADOS_INVALIDOS',
                    'erro' => 'Dados inválidos.',
                    'campos' => $e->errors(),
                ], 422);
            }
        });

        // 404 na API no mesmo formato. Cobre rota inexistente, id fora do padrão (whereUuid) e
        // registro não encontrado (o Laravel converte o ModelNotFoundException neste erro).
        $exceptions->render(function (NotFoundHttpException $e, Request $request) {
            if ($request->is('api/*')) {
                return response()->json([
                    'codigo' => 'NAO_ENCONTRADO',
                    'erro' => 'Recurso não encontrado.',
                ], 404);
            }
        });

        // Regra genérica: QUALQUER outro erro da API no mesmo formato, sem expor detalhes internos
        // (métodos aceitos no header Allow, mensagem da exceção, stack trace), nem com APP_DEBUG.
        // Vem por ÚLTIMO: os handlers acima, mais específicos, têm prioridade.
        // O log não muda: o Laravel registra a exceção ANTES de renderizar (os 4xx ele ignora
        // de propósito, porque são erro de quem chamou, não bug nosso).
        $exceptions->render(function (Throwable $e, Request $request) {
            if (! $request->is('api/*')) {
                return null; // fora da API (web), segue o padrão do Laravel
            }

            // Erro HTTP já tem status (abort(403), método errado...); o resto é bug → 500.
            $status = $e instanceof HttpExceptionInterface ? $e->getStatusCode() : 500;

            [$codigo, $mensagem] = match (true) {
                $status === 405 => ['METODO_NAO_PERMITIDO', 'Método não permitido.'],
                $status === 429 => ['MUITAS_REQUISICOES', 'Muitas requisições. Tente novamente mais tarde.'],
                $status >= 400 && $status < 500 => ['REQUISICAO_INVALIDA', 'Requisição inválida.'],
                default => ['ERRO_INTERNO', 'Erro interno. Tente novamente mais tarde.'],
            };

            // Headers só no 429: o Retry-After diz ao cliente quando tentar de novo. Nos outros
            // eles não ajudam e podem expor coisas (ex.: o 405 traria "Allow: GET, HEAD, POST").
            $headers = $status === 429 && $e instanceof HttpExceptionInterface ? $e->getHeaders() : [];

            // Status fora da faixa de erro (não deveria acontecer) também vira 500.
            if ($status < 400 || $status > 599) {
                $status = 500;
            }

            return response()->json(['codigo' => $codigo, 'erro' => $mensagem], $status, $headers);
        });
    })->create();
