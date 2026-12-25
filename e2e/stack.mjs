import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { Mongo } from './mongo.mjs';

const ex = promisify(execFile);
export const ROOT = path.resolve(import.meta.dirname, '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sh = async (cmd, args, opt = {}) => (await ex(cmd, args, { maxBuffer: 1e8, ...opt })).stdout;
const IMAGE = 'gradle:9.9.4-jdk27';
const me = `${process.getuid()}:${process.getgid()}`;

export const counted = () => {
  const skip = /^(\.git|\.gitignore|\.gradle|\.codex-runs|\.agy-runs|build|e2e|tasks|worklog|sample|.*\.md)$/;
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((f) => (d === '' && skip.test(f.name) ? [] : f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)]));
  return walk('').map((f) => ({ file: f, bytes: fs.statSync(path.join(ROOT, f)).size }));
};

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

export async function prepare(final) {
  const files = counted(), run = fs.mkdtempSync(path.join(os.tmpdir(), 'pharmacy-e2e-'));
  const hash = crypto.createHash('sha256');
  for (const { file } of files) hash.update(file + '\0').update(fs.readFileSync(path.join(ROOT, file)));
  const key = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'build.gradle'))).digest('hex').slice(0, 12);
  const cache = path.join(os.homedir(), '.cache/pharmacy-e2e', key);
  const copy = (to) => files.forEach(({ file }) => { fs.mkdirSync(path.dirname(path.join(to, file)), { recursive: true }); fs.copyFileSync(path.join(ROOT, file), path.join(to, file)); });
  if (!fs.existsSync(path.join(cache, 'ready'))) {
    fs.mkdirSync(cache, { recursive: true });
    copy(path.join(run, 'warm'));
    await sh('docker', ['run', '--rm', '-v', `${run}/warm:/home/gradle`, '-v', `${cache}:/cache`, IMAGE, 'bash', '-c', `set -e
gradle -q --no-daemon -g /cache/gradle installDist & (apt-get update -qq && apt-get install -y -qq faketime) >/dev/null 2>&1; wait %1
mkdir -p /cache/jars; cp build/install/*/lib/*.jar /cache/jars/; rm -f /cache/jars/gradle.jar
cp $(find /usr/lib -name libfaketimeMT.so.1) /cache/; find /cache/gradle \\( -name '*.lock' -o -name gc.properties \\) -delete
rm -rf /home/gradle/build; chown -R ${me} /cache /home/gradle; touch /cache/ready; chown ${me} /cache/ready`]);
  }
  if (!final) {
    const w = path.join(run, 'src'), out = path.join(run, 'classes');
    copy(w);
    fs.mkdirSync(out);
    await sh('docker', ['run', '--rm', '-u', me, '-v', `${w}:/w:ro`, '-v', `${out}:/out`, '-v', `${cache}/jars:/jars:ro`, IMAGE, 'bash', '-c', `javac -d /out -cp '/jars/*' $(find /w/src -name '*.java')`]);
  }
  return { files, run, cache, final, copy, hash: hash.digest('hex').slice(0, 12), bytes: files.reduce((a, f) => a + f.bytes, 0) };
}

export async function cleanup(env) {
  if (env.final) await sh('docker', ['run', '--rm', '-v', `${env.run}:/x`, IMAGE, 'bash', '-c', 'rm -rf /x/*']).catch(() => {});
  fs.rmSync(env.run, { recursive: true, force: true });
}

export class Stack {
  constructor(env, name, clock) {
    this.env = env;
    this.fake = clock;
    this.name = name;
    this.dir = path.join(env.run, 's-' + name);
    this.project = `pfifo-${path.basename(env.run).slice(-6).toLowerCase()}-${name}`;
    this.passwords = { admin: crypto.randomUUID() };
  }

  async start() {
    const { env, dir } = this;
    env.copy(path.join(dir, 'app'));
    fs.mkdirSync(path.join(dir, 'ft'));
    fs.copyFileSync(path.join(env.cache, 'libfaketimeMT.so.1'), path.join(dir, 'ft/libfaketimeMT.so.1'));
    fs.writeFileSync(path.join(dir, 'ft/time'), '+0\n');
    if (!env.final) fs.cpSync(path.join(env.run, 'classes'), path.join(dir, 'classes'), { recursive: true });
    this.port = await freePort();
    this.dbPort = await freePort();
    this.url = `http://127.0.0.1:${this.port}`;
    this.vars = { ...process.env, PORT: this.port, DBPORT: this.dbPort, RUN: dir, CACHE: env.cache, P: this.passwords.admin };
    this.db = new Mongo(this.dbPort);
    await this.compose('up', '-d', '--quiet-pull');
    await this.ready();
    return this;
  }

  compose(...args) {
    const f = ['compose', '-p', this.project, '--project-directory', path.join(this.dir, 'app'), '-f', path.join(this.dir, 'app/compose.yaml'), '-f', path.join(ROOT, 'e2e/test.yaml')];
    if (!this.env.final) f.push('-f', path.join(ROOT, 'e2e/fast.yaml'));
    if (this.fake) f.push('-f', path.join(ROOT, 'e2e/clock.yaml'));
    return sh('docker', [...f, ...args], { env: this.vars });
  }

  async ready() {
    const end = Date.now() + (this.env.final ? 400000 : 100000);
    for (let i = 1; Date.now() < end; i++) {
      try {
        const r = await fetch(this.url + '/g', { method: 'PUT', headers: { x: '1' }, body: '{}', signal: AbortSignal.timeout(5000) });
        if (r.ok) return;
      } catch {}
      if (i % 8 === 0 && !(await this.compose('ps', '--status', 'running', '--services')).includes('a')) break;
      await sleep(250);
    }
    throw new Error(`${this.name}: แอปไม่พร้อม\n` + (await this.logs('a')).slice(-3000));
  }

  logs(s) { return this.compose('logs', '--no-color', '--no-log-prefix', s); }

  async restart() {
    this.db.close();
    await this.compose('restart', '-t', '3');
    await this.ready();
  }

  async killDb() {
    await this.compose('kill', '-s', 'KILL', 'd');
    this.db.close();
    await this.compose('start', 'd');
    for (let i = 0; i < 60; i++) {
      try { await this.db.cmd({ ping: 1 }); return; } catch { await sleep(200); }
    }
    throw new Error('mongod ไม่กลับมา');
  }

  jar() { return { cookie: '' }; }

  async api(jar, op, body = {}, { csrf = true, method = 'PUT', signal } = {}) {
    const headers = { ...(csrf ? { x: '1' } : {}), ...(jar.cookie ? { cookie: jar.cookie } : {}) };
    const r = await fetch(`${this.url}/${op}`, { method, headers, body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body), signal });
    for (const c of r.headers.getSetCookie()) jar.cookie = c.split(';')[0];
    const text = await r.text();
    let json;
    try { json = JSON.parse(text); } catch {}
    return { status: r.status, ok: r.ok, json, text };
  }

  async state(jar) { return (await this.api(jar, 'g')).json; }

  async login(name) {
    const jar = this.jar(), r = await this.api(jar, 'l', { n: name, k: this.passwords[name] });
    if (!r.ok) throw new Error(`login ${name}: ${r.status} ${r.text}`);
    return jar;
  }

  async clock(target) {
    const at = target && Date.parse(target + '+07:00');
    const offset = target ? Math.ceil((at - Date.now()) / 1000) : 0, f = path.join(this.dir, 'ft/time');
    fs.writeFileSync(f + '.new', `${offset < 0 ? '' : '+'}${offset}\n`);
    fs.renameSync(f + '.new', f);
    const jar = this.jar(), end = Date.now() + 15000;
    while (Date.now() < end) {
      const { t } = await this.state(jar);
      if (Math.abs(Date.parse(t.slice(0, 19) + '+07:00') - Date.now() - offset * 1000) < 3000) return t;
      await sleep(150);
    }
    throw new Error('นาฬิกาแอปไม่ตาม ' + target);
  }

  async stop() {
    this.db.close();
    await this.compose('down', '-v', '-t', '1');
  }
}
