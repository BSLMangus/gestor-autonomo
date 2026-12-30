import type { EvalSuiteReport } from "../../core/contracts/types";

export const EVALS_RUNNER_ENABLED = false;

export function runOnDeviceEvalsSuite(): Promise<EvalSuiteReport> {
  return Promise.reject(
    new Error("La suite de evaluación interna solo está disponible en entorno de desarrollo.")
  );
}
