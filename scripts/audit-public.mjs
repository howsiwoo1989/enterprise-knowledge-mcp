// Local text hygiene scan. Does not upload content, change files, or initialize Git.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const ignoredRoots = new Set(['node_modules', 'dist', 'coverage', '.git']);
const result = { textFiles: 0, excludedTextFiles: 0, binaryFiles: 0, symlinks: 0, candidates: [], firstPartyContacts: [], firstPartyUrls: [], reviewedDependencyExamples: [], findings: [] };
// Reviewed upstream documentation/test/parser literals, not real credentials.
// A dependency file change invalidates the exception and requires fresh review.
const reviewed = new Map([
  ['node_modules/@types/node/crypto.d.ts:assigned-secret','4c829ab315f57c5442c6667b53769975acbf92003a66aef19bce151987675bd1'],
  ['node_modules/@types/node/http.d.ts:credential-in-url','fa7834c715d5357e4540cee40ce96c3250ddb67a7b879a6b7fa0e86d6696f121'],
  ['node_modules/@types/node/https.d.ts:credential-in-url','a10f0e1854f3316d7ee437b79649e5a6ae3ae14ffe6322b02d4987071a95362e'],
  ['node_modules/@types/node/url.d.ts:credential-in-url','5b7aa3c4c1a5d81b411e8cb302b45507fea9358d3569196b27eb1a27ae3a90ef'],
  ['node_modules/fast-uri/test/fixtures/uri-js-parse.json:credential-in-url','c954f79d2fa7f4d9779a6e7514cdf8df1eeb95d0097ea62cd3b785d20f2d0859'],
  ['node_modules/fast-uri/test/host-delimiter-security.test.js:credential-in-url','3a3f18fef846fa6511a3a0d9b3f43012c79798f5981c3f9575661c78225af6a3'],
  ['node_modules/zod/src/v4/classic/tests/string.test.ts:credential-in-url','04f902a3638ff3c33f78ee3dacba72a1a9e87034f00d8eded5f65acf2adc0f3a'],
  ['node_modules/jose/dist/webapi/key/import.js:private-key','bc81b4854abd43d638b341c62218868da86db74f806e0975b4faeabc1870a4bd'],
  ['node_modules/zod/src/v4/mini/tests/string.test.ts:jwt-like','f4ebdab74387516508d0ce96a56979fe06af7e2425dccc13d34c0a229ba3a050'],
]);
const urls = new Map();
const detectors = [
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ['cloud-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  ['npm-token', /\bnpm_[A-Za-z0-9]{30,}\b/],
  ['model-key', /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}\b/],
  ['jwt-like', /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{16,}\b/],
  ['live-webhook', /https:\/\/(?:hooks\.slack\.com\/services\/|(?:discord(?:app)?\.com)\/api\/webhooks\/|[^\s/]+\.webhook\.office\.com\/)/i],
  ['jira-host', /https?:\/\/[^\s/]+(?:\.atlassian\.net|jira\.[^\s/]+)(?:[/:]|$)/i],
  ['credential-in-url', /https?:\/\/[^\s/@:]+:[^\s/@]+@/i],
  ['assigned-secret', /(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|webhook[_-]?url)\s*[:=]\s*['"][^'"\r\n]{12,}['"]/i],
];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name), name = relative(root, path).replaceAll('\\', '/');
    if (entry.isSymbolicLink()) { result.symlinks++; continue; }
    if (entry.isDirectory()) { if (entry.name !== '.git') walk(path); continue; }
    const excluded = ignoredRoots.has(name.split('/')[0]) || /(?:^|\/)\.env[^/]*$/.test(name) || name.endsWith('.log');
    if (!excluded) result.candidates.push(name);
    if (!ignoredRoots.has(name.split('/')[0]) && /(?:^|\/)\.env[^/]*$/.test(name)) result.findings.push({ path: name, rule: 'local-env-file-requires-review', excluded: true });
    const bytes = readFileSync(path);
    if (bytes.includes(0)) { result.binaryFiles++; continue; }
    const text = bytes.toString('utf8');
    if (text.includes('\uFFFD')) { result.binaryFiles++; continue; }
    result.textFiles++; if (excluded) result.excludedTextFiles++;
    for (const [rule, pattern] of detectors) if (pattern.test(text)) {
      const finding = { path: name, rule, excluded };
      if (excluded && reviewed.get(`${name}:${rule}`) === createHash('sha256').update(text).digest('hex')) result.reviewedDependencyExamples.push(finding);
      else result.findings.push(finding);
    }
    if (excluded) continue;
    if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(text) || /\b\d{2,3}[- ]\d{3,4}[- ]\d{4}\b/.test(text) || /(?:[A-Z]:[/\\]Users[/\\]|\/Users\/|\/home\/)[^/\\\s]+/.test(text)) result.firstPartyContacts.push(name);
    for (const match of text.matchAll(/https?:\/\/[^\s"'`<>\)\\]+/g)) {
      const url = match[0].replace(/[.,;]+$/, '');
      try {
        const host = new URL(url).hostname;
        const paths = urls.get(host) ?? new Set(); paths.add(name); urls.set(host, paths);
      } catch { result.findings.push({ path: name, rule: 'unparsed-url-review', excluded: false }); }
    }
  }
}
walk(root);
const ignore = readFileSync(join(root, '.gitignore'), 'utf8').split(/\r?\n/);
for (const rule of ['node_modules/', 'dist/', '.env*']) if (!ignore.includes(rule)) result.findings.push({ path: '.gitignore', rule: `missing-ignore:${rule}`, excluded: false });
result.firstPartyUrls = [...urls].sort(([a], [b]) => a.localeCompare(b)).map(([host, paths]) => ({ host, files: [...paths].sort() }));
result.candidates.sort();
console.log(JSON.stringify(result, null, 2));
if (result.findings.length || result.firstPartyContacts.length || result.symlinks) process.exitCode = 1;
