import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendDir, '..');
const backendDir = path.join(repoRoot, 'backend');
const generatedDir = path.join(frontendDir, 'src', 'api', 'generated');
const openApiJsonPath = path.join(generatedDir, 'openapi.json');
const schemaOutPath = path.join(generatedDir, 'schema.d.ts');

fs.mkdirSync(generatedDir, { recursive: true });

const winVenvPython = path.join(backendDir, '.venv', 'Scripts', 'python.exe');
const unixVenvPython = path.join(backendDir, '.venv', 'bin', 'python');
const pythonBin = fs.existsSync(winVenvPython)
  ? winVenvPython
  : fs.existsSync(unixVenvPython)
    ? unixVenvPython
    : 'python';

const schemaJson = execFileSync(
  pythonBin,
  [
    '-X',
    'utf8',
    '-c',
    'import json, sys; sys.path.insert(0, "."); from app.main import app; print(json.dumps(app.openapi(), indent=2, sort_keys=True))',
  ],
  {
    cwd: backendDir,
    env: { ...process.env, PYTHONUTF8: '1' },
    maxBuffer: 32 * 1024 * 1024,
    encoding: 'utf8',
  },
);

fs.writeFileSync(openApiJsonPath, schemaJson, 'utf8');

const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
execFileSync(
  npxBin,
  ['openapi-typescript', openApiJsonPath, '-o', schemaOutPath],
  {
    cwd: frontendDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  },
);

console.log(`Generated OpenAPI TypeScript schema at ${path.relative(repoRoot, schemaOutPath)}`);
