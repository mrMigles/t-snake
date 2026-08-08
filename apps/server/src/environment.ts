import { existsSync } from 'node:fs';
import path from 'node:path';

export function loadEnvironment(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env')
  ];
  const envFile = candidates.find((candidate) => existsSync(candidate));
  if (envFile) process.loadEnvFile(envFile);
}
