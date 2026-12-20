import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface DataPaths {
  root: string
  dbFile: string
  secretsFile: string
  strategiesDir: string
  skillsDir: string
  sessionsDir: string
  thumbsDir: string
}

export function resolveDataDir(override?: string): string {
  const raw = override?.trim() || process.env.DATASET_FACTORY_HOME?.trim()
  if (raw) {
    return path.resolve(raw)
  }
  return path.join(os.homedir(), '.dataset-factory')
}

export function getDataPaths(dataDir?: string): DataPaths {
  const root = resolveDataDir(dataDir)
  return {
    root,
    dbFile: path.join(root, 'data.db'),
    secretsFile: path.join(root, 'secrets.json'),
    strategiesDir: path.join(root, 'strategies'),
    skillsDir: path.join(root, 'skills'),
    sessionsDir: path.join(root, 'sessions'),
    thumbsDir: path.join(root, 'cache', 'thumbs'),
  }
}

export function ensureDataDirs(paths: DataPaths): void {
  fs.mkdirSync(paths.root, { recursive: true })
  fs.mkdirSync(paths.strategiesDir, { recursive: true })
  fs.mkdirSync(paths.skillsDir, { recursive: true })
  fs.mkdirSync(paths.sessionsDir, { recursive: true })
  fs.mkdirSync(paths.thumbsDir, { recursive: true })
}
