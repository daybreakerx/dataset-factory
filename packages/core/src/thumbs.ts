import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import type { DataPaths } from './paths.js'

const THUMB_MAX_SIZE = 320

export async function getOrCreateThumbnail(
  paths: DataPaths,
  absImagePath: string,
): Promise<string> {
  const stat = fs.statSync(absImagePath)
  const key = crypto
    .createHash('sha256')
    .update(`${absImagePath}|${stat.mtimeMs}|${stat.size}`)
    .digest('hex')
    .slice(0, 24)

  const thumbPath = path.join(paths.thumbsDir, `${key}.webp`)
  if (fs.existsSync(thumbPath)) {
    return thumbPath
  }

  fs.mkdirSync(paths.thumbsDir, { recursive: true })
  const tmpPath = `${thumbPath}.${crypto.randomBytes(4).toString('hex')}.tmp`
  await sharp(absImagePath)
    .rotate()
    .resize(THUMB_MAX_SIZE, THUMB_MAX_SIZE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toFile(tmpPath)

  fs.renameSync(tmpPath, thumbPath)
  return thumbPath
}
