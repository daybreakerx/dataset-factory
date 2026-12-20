import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { DataPaths } from './paths.js'

type SecretsMap = Record<string, string>

function readSecretsMap(secretsFile: string): SecretsMap {
  if (!fs.existsSync(secretsFile)) return {}
  try {
    const raw = fs.readFileSync(secretsFile, 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: SecretsMap = {}
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.length > 0) {
          out[k] = v
        }
      }
      return out
    }
    return {}
  } catch {
    return {}
  }
}

function writeSecretsMap(secretsFile: string, map: SecretsMap): void {
  const dir = path.dirname(secretsFile)
  fs.mkdirSync(dir, { recursive: true })
  const tmpFile = path.join(dir, `.secrets.${crypto.randomBytes(6).toString('hex')}.tmp`)
  fs.writeFileSync(tmpFile, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600 })
  try {
    fs.chmodSync(tmpFile, 0o600)
  } catch {
    // chmod may be a no-op on Windows
  }
  fs.renameSync(tmpFile, secretsFile)
}

export class SecretsStore {
  constructor(private readonly paths: DataPaths) {}

  get(endpointId: string): string | undefined {
    const map = readSecretsMap(this.paths.secretsFile)
    return map[endpointId]
  }

  has(endpointId: string): boolean {
    return Boolean(this.get(endpointId))
  }

  set(endpointId: string, apiKey: string): void {
    const map = readSecretsMap(this.paths.secretsFile)
    const trimmed = apiKey.trim()
    if (!trimmed) {
      delete map[endpointId]
    } else {
      map[endpointId] = trimmed
    }
    writeSecretsMap(this.paths.secretsFile, map)
  }

  delete(endpointId: string): void {
    const map = readSecretsMap(this.paths.secretsFile)
    if (!(endpointId in map)) return
    delete map[endpointId]
    writeSecretsMap(this.paths.secretsFile, map)
  }

  listAllValues(): string[] {
    return Object.values(readSecretsMap(this.paths.secretsFile)).filter((v) => v.length >= 6)
  }
}

export function redactSecrets(input: string, secrets: string[]): string {
  let output = input
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      output = output.split(secret).join('[REDACTED]')
    }
  }
  return output
}
