import { createHandler } from '../lambda';
import { LambdaRuntime, runLambda } from './runtime-api';

/**
 * Programa `bootstrap` del runtime propio (`provided.al2023`): `bun run
 * build:lambda` lo compila con Bun incluido. Sin `await` en el nivel superior:
 * el bytecode precompilado (arranque en frío más corto) exige CommonJS.
 */
async function main(): Promise<number> {
  const api = process.env.AWS_LAMBDA_RUNTIME_API;
  if (!api) {
    console.error('Falta AWS_LAMBDA_RUNTIME_API: este programa es el runtime de Lambda y solo corre allí.');
    return 1;
  }
  // Un error al armar la app (variables, base) se reporta a Lambda y queda en CloudWatch
  return (await runLambda(new LambdaRuntime({ api }), createHandler)) ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    // La Runtime API dejó de responder: Lambda reinicia el entorno
    console.error('El runtime se detuvo:', error);
    process.exit(1);
  },
);
