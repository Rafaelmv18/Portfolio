<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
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
    })->create();
