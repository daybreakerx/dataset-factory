#!/usr/bin/env node
/**
 * 设计令牌构建：tokens.json → tokens.css
 *
 * tokens.json 是唯一源；tokens.css 是生成物，禁止手改。
 * 用法：node scripts/build-tokens.mjs [--check]
 *   --check 只比对、不写盘；生成物与源不一致时退出码 1（CI 用）。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'tokens.json');
const CSS_OUT = path.join(ROOT, 'tokens.css');
const CHECK = process.argv.includes('--check');

const raw = JSON.parse(fs.readFileSync(SRC, 'utf8'));

function walk(node, prefix, out) {
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    const p = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && typeof value.$type === 'string') {
      out.push({ path: p, token: value });
    } else if (value && typeof value === 'object') {
      walk(value, p, out);
    }
  }
}

const tokens = [];
walk(raw, '', tokens);

function resolveAlias(value) {
  if (typeof value !== 'string') return null;
  const m = value.match(/^\{([^}]+)\}$/);
  return m ? m[1] : null;
}

function valueToCss(value) {
  if (value && typeof value === 'object' && 'value' in value && 'unit' in value) {
    return `${value.value}${value.unit}`;
  }
  if (value && typeof value === 'object' && value.colorSpace && value.hex) {
    const alpha = value.alpha ?? 1;
    return alpha < 1
      ? `${value.hex}${Math.round(alpha * 255).toString(16).padStart(2, '0').toUpperCase()}`
      : value.hex;
  }
  return value;
}

function cssValue(token, mode = 'light') {
  if (mode === 'dark') {
    const dark = token.$extensions?.modes?.dark;
    if (!dark) return null;
    return dark.cssValue ?? valueToCss(dark.value);
  }
  return token.$extensions?.cssValue ?? valueToCss(token.$value);
}

function fontFamilyValue(token) {
  if (Array.isArray(token.$value)) {
    return token.$value.map((f) => (/\s/.test(f) ? `"${f}"` : f)).join(', ');
  }
  return String(token.$value);
}

function formatDimension(v) {
  if (typeof v === 'number') return `${v}px`;
  if (v && typeof v === 'object' && 'value' in v && 'unit' in v) return `${v.value}${v.unit}`;
  return String(v);
}

function cssLine(token) {
  const varName = token.$extensions?.cssVar;
  if (!varName) return null;
  let value;
  if (token.$type === 'fontFamily') value = cssValue(token) ?? fontFamilyValue(token);
  else if (token.$type === 'dimension') value = cssValue(token) ?? formatDimension(token.$value);
  else value = cssValue(token) ?? String(token.$value);
  if (value == null) return null;
  const desc = token.$description ? ` /* ${token.$description} */` : '';
  return `  ${varName}: ${value};${desc}`;
}

const GROUPS = [
  ['color', '颜色'],
  ['radius', '圆角'],
  ['space', '间距'],
  ['height', '控件高度'],
  ['icon', '图标尺寸'],
  ['width', '宽度'],
  ['fontSize', '字号'],
  ['lineHeight', '行高'],
  ['fontWeight', '字重'],
  ['fontFamily', '字体族'],
  ['shadow', '阴影'],
  ['z', '层级'],
  ['duration', '时长'],
  ['easing', '缓动']
];

const byGroup = new Map();
for (const item of tokens) {
  const group = item.path.split('.')[0];
  if (!byGroup.has(group)) byGroup.set(group, []);
  byGroup.get(group).push(item);
}

const rootLines = [];
const darkLines = [];
for (const [group, title] of GROUPS) {
  const list = byGroup.get(group) || [];
  if (!list.length) continue;
  rootLines.push(`  /* ---- ${title} ---- */`);
  let hasDark = false;
  for (const item of list) {
    const line = cssLine(item.token);
    if (!line) continue;
    rootLines.push(line);
    if (item.token.$extensions?.modes?.dark) {
      const varName = item.token.$extensions.cssVar;
      const darkValue = cssValue(item.token, 'dark');
      if (darkValue != null) {
        if (!hasDark) {
          darkLines.push(`  /* ---- ${title} ---- */`);
          hasDark = true;
        }
        darkLines.push(`  ${varName}: ${darkValue};`);
      }
    }
  }
}

const css = `/* ==========================================================================
   Dataset Factory · 设计令牌（生成物，禁止手改）
   ------------------------------------------------------------------
   唯一源：frontend/tokens.json
   生成：node scripts/build-tokens.mjs
   校验：node scripts/build-tokens.mjs --check
   说明：颜色保留 HSL 通道写法，供 hsl(var(--x) / alpha) 使用。
   ========================================================================== */

:root {
${rootLines.join('\n')}
}

.dark {
${darkLines.join('\n')}
}
`;

if (CHECK) {
  const existing = fs.existsSync(CSS_OUT) ? fs.readFileSync(CSS_OUT, 'utf8') : '';
  if (existing !== css) {
    console.error('tokens.css 与 tokens.json 不一致；请运行 node scripts/build-tokens.mjs');
    process.exit(1);
  }
  console.log('tokens.css 已是最新');
} else {
  fs.writeFileSync(CSS_OUT, css, 'utf8');
  console.log(`wrote ${path.relative(ROOT, CSS_OUT)}`);
}
