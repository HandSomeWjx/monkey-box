import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

const seen = new Set();
const files = readdirSync('scripts').filter(f => f.endsWith('.user.js'));
assert(files.length, '未找到用户脚本');
for (const file of files) {
  const path = 'scripts/' + file;
  const url = 'https://raw.githubusercontent.com/HandSomeWjx/userscripts/main/' + path;
  const source = readFileSync(path, 'utf8');
  const check = (ok, reason) => assert(ok, file + ' ' + reason);
  execFileSync(process.execPath, ['--check', path]);
  check(!/-v?\d+(?:\.\d+)+(?:-|\.user\.js$)/i.test(file), '文件名含版本号');
  check(!/gh[pousr]_|github_pat_|BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY/i.test(source), '疑似凭据');
  const header = source.match(/^\/\/ ==UserScript==\r?\n([\s\S]*?)^\/\/ ==\/UserScript==\r?$/m)?.[1];
  check(header, '元数据块不完整');
  const meta = {};
  for (const key of ['name', 'namespace', 'version', 'updateURL', 'downloadURL']) {
    const rows = [...header.matchAll(new RegExp('^//[ \\t]+@' + key + '[ \\t]+(.+)$', 'gm'))];
    check(rows.length === 1 && rows[0][1].trim(), '@' + key + ' 缺失、为空或重复');
    meta[key] = rows[0][1].trim();
  }
  check(meta.updateURL === url && meta.downloadURL === url, '更新或下载地址不符');
  const id = JSON.stringify([meta.namespace, meta.name]);
  check(!seen.has(id), '脚本身份重复');
  seen.add(id);
  console.log('OK', file, meta.version);
}
