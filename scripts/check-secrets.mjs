#!/usr/bin/env node
// Scan tracked files for provider keys, tokens and private key blocks.
// It prints file, line and match length only. The full match is never printed.
// Run: node scripts/check-secrets.mjs   (also in CI: npm run check:secrets)

import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const ALLOW_PREFIXES = [
  'apps/server/src/db/demo.ts',
  'apps/server/test/',
  'docs/',
  '.github/ISSUE_TEMPLATE/',
];
const ALLOW_FILES = new Set([
  'README.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'AGENTS.md',
  '.env.example',
  'scripts/check-secrets.mjs',
]);
const SKIP_FILES = new Set(['package-lock.json']);

const PATTERNS = [
  ['OpenAI-style key', /\bsk-(?:admin-|ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g],
  ['OpenRouter key', /\bsk-or-v1-[A-Za-z0-9]{20,}\b/g],
  ['Groq key', /\bgsk_[A-Za-z0-9]{20,}\b/g],
  ['OpenCode key', /\boc_sk_[A-Za-z0-9]{16,}\b/g],
  ['GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g],
  ['GitHub PAT', /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{30,}\b/g],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
  ['Private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g],
  ['Master key value', /QUOTAWATCH_MASTER_KEY\s*=\s*[0-9a-fA-F]{64}\b/g],
];

function allowed(file) {
  if (ALLOW_FILES.has(file)) return true;
  return ALLOW_PREFIXES.some((prefix) => file === prefix || file.startsWith(prefix));
}

function listTrackedFiles() {
  const output = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' });
  return output.split('\0').filter(Boolean);
}

const findings = [];
for (const file of listTrackedFiles()) {
  if (SKIP_FILES.has(file) || allowed(file)) continue;
  let info;
  try {
    info = statSync(file);
  } catch {
    continue; // file removed from disk but still in the index
  }
  if (!info.isFile() || info.size > 1_000_000) continue;
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue; // binary or unreadable
  }
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    for (const [name, pattern] of PATTERNS) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(lines[i])) !== null) {
        findings.push({ file, line: i + 1, name, length: match[0].length });
      }
    }
  }
}

if (findings.length === 0) {
  console.log('Secret scan: no key-like strings found in tracked files.');
  process.exit(0);
}

console.error(`Secret scan: ${findings.length} possible secret(s) found.`);
for (const f of findings) {
  console.error(`  ${f.file}:${f.line}  possible ${f.name} (${f.length} chars)`);
}
console.error('Remove the value, rotate the key, and rewrite history if it was committed.');
process.exit(1);
