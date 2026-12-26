import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { FIRST, ROLES, body, decode, encode, parse, request } from './app.mjs';
import { Mongo } from './mongo.mjs';

const ex = promisify(execFile);
export const ROOT = path.resolve(import.meta.dirname, '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const sh = async (cmd, args, opt = {}) => (await ex(cmd, args, { maxBuffer: 1e8, ...opt })).stdout;
const IMAGE = 'gradle:9.9.4-jdk27', JBANG = '0.145.0', JBANG_SHA = 'c3f279d43b9054c8a64d56b1fb64ddc68aced6c0b3989a1c2ae9792f617a3557';
const me = `${process.getuid()}:${process.getgid()}`;

export const counted = () => {
  const skip = /^(\.git|\.gitignore|\.gradle|\.codex-runs|\.agy-runs|build|design|e2e|tasks|worklog|sample|.*\.md)$/;
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((f) => (d === '' && skip.test(f.name) ? [] : f.isDirectory() ? walk(path.join(d, f.name)) : [path.join(d, f.name)]));
  return walk('').map((f) => ({ file: f, bytes: fs.statSync(path.join(ROOT, f)).size }));
};

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

export async function prepare(final) {
  const files = counted(), run = fs.mkdtempSync(path.join(os.tmpdir(), 'pharmacy-e2e-'));
  const hash = crypto.createHash('sha256');
  for (const { file } of files) hash.update(file + '\0').update(fs.readFileSync(path.join(ROOT, file)));
  const deps = files.filter((f) => !/\.(java|html)$/.test(f.file)).map((f) => fs.readFileSync(path.join(ROOT, f.file), 'utf8')).join().match(/[\w.-]+:[\w.-]+:\d[\w.-]*/g).sort().join();
  const key = crypto.createHash('sha256').update(IMAGE + JBANG + deps).digest('hex').slice(0, 12);
  const cache = path.join(os.homedir(), '.cache/pharmacy-e2e', key);
  const copy = (to) => files.forEach(({ file }) => { fs.mkdirSync(path.dirname(path.join(to, file)), { recursive: true }); fs.copyFileSync(path.join(ROOT, file), path.join(to, file)); });
  if (!fs.existsSync(path.join(cache, 'ready'))) {
    fs.mkdirSync(cache, { recursive: true });
    copy(path.join(run, 'warm'));
    console.log('  โหลด dependency ลง cache ครั้งแรก');
    await sh('docker', ['run', '--rm', '-v', `${run}/warm:/home/gradle`, '-v', `${cache}:/cache`, IMAGE, 'bash', '-c', `set -e
curl -fsSLo /tmp/jbang.zip https://github.com/jbangdev/jbang/releases/download/v${JBANG}/jbang-${JBANG}.zip
echo '${JBANG_SHA}  /tmp/jbang.zip' | sha256sum -c
unzip -q /tmp/jbang.zip -d /tmp; mv /tmp/jbang-${JBANG} /cache/jbang
export JBANG_REPO=/tmp/m2; mkdir -p /cache/jars
/cache/jbang/bin/jbang build A.java
/cache/jbang/bin/jbang info classpath A.java | tr ':' '\\n' | grep '^/tmp/m2/' | xargs cp -t /cache/jars
chown -R ${me} /cache /home/gradle; touch /cache/ready; chown ${me} /cache/ready`]);
  }
  await sh('cc', ['-O2', '-shared', '-fPIC', '-o', path.join(run, 'clock.so'), path.join(ROOT, 'e2e/clock.c'), '-ldl']);
  if (!final) {
    const w = path.join(run, 'src'), out = path.join(run, 'classes');
    copy(w);
    fs.mkdirSync(out);
    await sh('docker', ['run', '--rm', '-u', me, '-v', `${w}:/w:ro`, '-v', `${out}:/out`, '-v', `${cache}/jars:/jars:ro`, IMAGE, 'bash', '-c', `javac -d /out -cp '/jars/*' $(find /w -name '*.java')`]);
  }
  return { files, run, cache, final, copy, hash: hash.digest('hex').slice(0, 12), bytes: files.reduce((a, f) => a + f.bytes, 0) };
}

export async function cleanup(env) {
  if (env.final) await sh('docker', ['run', '--rm', '-v', `${env.run}:/x`, IMAGE, 'bash', '-c', 'rm -rf /x/*']).catch(() => {});
  fs.rmSync(env.run, { recursive: true, force: true });
}

const numbers = new Map();
const number = (key) => /^\d+$/.test(key) ? key : numbers.get(key) ?? numbers.set(key, String(9e8 + numbers.size)).get(key);

export class Stack {
  constructor(env, name) {
    this.env = env;
    this.name = name;
    this.dir = path.join(env.run, 's-' + name);
    this.project = `pfifo-${path.basename(env.run).slice(-6).toLowerCase()}-${name}`;
    this.passwords = { admin: crypto.randomUUID() };
    this.epoch = 0;
    this.users = [];
  }

  async start() {
    const { env, dir } = this;
    env.copy(path.join(dir, 'app'));
    fs.mkdirSync(path.join(dir, 'ft'));
    fs.copyFileSync(path.join(env.run, 'clock.so'), path.join(dir, 'ft/clock.so'));
    fs.writeFileSync(path.join(dir, 'ft/offset'), Buffer.alloc(8));
    if (!env.final) fs.cpSync(path.join(env.run, 'classes'), path.join(dir, 'classes'), { recursive: true });
    this.port = await freePort();
    this.dbPort = await freePort();
    this.url = `http://127.0.0.1:${this.port}`;
    this.vars = { ...process.env, PORT: this.port, DBPORT: this.dbPort, RUN: dir, CACHE: env.cache, COMPOSE_IGNORE_ORPHANS: '1' };
    this.db = Object.assign(new Mongo(this.dbPort), { raw: Mongo.prototype.events, events() { return this.raw().then((d) => d.map(decode)); } });
    await this.compose('up', '-d', '--quiet-pull');
    await this.ready();
    return this;
  }

  compose(...args) {
    const f = ['compose', '-p', this.project, '--project-directory', this.dir, '-f', path.join(ROOT, 'e2e/test.yaml')];
    if (!this.env.final) f.push('-f', path.join(ROOT, 'e2e/fast.yaml'));
    return sh('docker', [...f, ...args], { env: this.vars });
  }

  async ready() {
    const end = Date.now() + (this.env.final ? 400000 : 100000);
    for (let i = 1; Date.now() < end; i++) {
      try {
        const r = await fetch(this.url, { signal: AbortSignal.timeout(5000) });
        if (r.ok) return;
      } catch {}
      if (i % 100 === 0 && !(await this.compose('ps', '--status', 'running', '--services')).split('\n').includes('a')) break;
      await sleep(25);
    }
    throw new Error(`${this.name}: แอปไม่พร้อม\n` + (await this.logs('a')).slice(-3000));
  }

  logs(s) { return this.compose('logs', '--no-color', '--no-log-prefix', s); }

  async restart() {
    this.db.close();
    await this.compose('restart', '-t', '3');
    this.epoch++;
    await this.ready();
  }

  async reload() {
    await sh('docker', ['restart', '-t', '0', `${this.project}-a-1`]);
    this.epoch++;
    await this.ready();
  }

  async reset(events) {
    await this.db.replace([...this.users, ...events.map(encode)]);
    await this.reload();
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

  jar(user) { return { cookie: '', user }; }

  async use(jar) {
    if (!jar.user || jar.epoch === this.epoch) return jar;
    jar.pending ??= (async () => {
      const epoch = this.epoch, fresh = await this.login(jar.user);
      Object.assign(jar, { cookie: fresh.cookie, epoch, pending: null });
    })();
    await jar.pending;
    return jar;
  }

  async api(jar, op, a = [], { key = 'k-' + crypto.randomUUID(), method = op === 'look' ? 'GET' : 'POST', origin = this.url, form, signal } = {}) {
    await this.use(jar);
    const get = method === 'GET', headers = jar.cookie ? { cookie: jar.cookie } : {};
    if (!get) headers['content-type'] = 'text/plain;charset=UTF-8';
    if (!get && origin) headers.origin = origin;
    const url = this.url + (get ? '/?q=' + encodeURIComponent(a[0] ?? '') : '/' + (key ? number(key) : ''));
    const r = await fetch(url, { method, headers, body: get ? undefined : form ?? body(request(op, a)), redirect: 'manual', signal });
    const cookies = r.headers.getSetCookie();
    for (const c of cookies) jar.cookie = c.split(';')[0];
    const text = await r.text();
    return { status: r.status, ok: r.status === 200 && /^\d+$/.test(text), text, type: r.headers.get('content-type'), cookies };
  }

  look(jar, q, opt = {}) { return this.api(jar, 'look', [q], opt); }

  async search(jar, q) {
    const r = await this.look(jar, q);
    if (r.status !== 200 || !r.type?.startsWith('text/plain')) throw new Error(`GET /?q= ได้ ${r.status} ${r.type}`);
    return parse(r.text);
  }

  state(jar) { return this.search(jar, ''); }

  async login(name) {
    const jar = this.jar(), r = await this.api(jar, 'login', [name, this.passwords[name]]);
    if (r.status !== 200 || !jar.cookie) throw new Error(`login ${name}: ${r.status} ${r.text.slice(0, 90)}`);
    return jar;
  }

  async setup(staff) {
    const first = await this.api(this.jar(), 'staff', ['admin', this.passwords.admin, ROLES.A]);
    if (first.status !== 200) throw new Error(`สร้าง admin ไม่ได้: ${first.status} ${first.text.slice(0, 90)}`);
    const admin = await this.login('admin');
    for (const [n, r] of staff) {
      this.passwords[n] = crypto.randomUUID();
      const x = await this.api(admin, 'staff', [n, this.passwords[n], ROLES[r]]);
      if (x.status !== 200) throw new Error(`สร้าง ${n} ไม่ได้: ${x.status} ${x.text.slice(0, 90)}`);
    }
    this.users = await this.db.raw();
    if (this.users.length !== FIRST) throw new Error('จำนวนบัญชีตั้งต้นไม่ตรงกับ FIRST: ' + this.users.length);
  }

  async clock(target) {
    const at = target && Date.parse(target.replace(' ', 'T') + '+07:00');
    const offset = target ? Math.ceil((at - Date.now()) / 1000) : 0, b = Buffer.alloc(8), f = fs.openSync(path.join(this.dir, 'ft/offset'), 'r+');
    b.writeBigInt64LE(BigInt(offset));
    fs.writeSync(f, b, 0, 8, 0);
    fs.closeSync(f);
    const jar = this.jar(), end = Date.now() + 15000;
    while (Date.now() < end) {
      const { t } = await this.state(jar);
      if (Math.abs(Date.parse(t.replace(' ', 'T') + '+07:00') - Date.now() - offset * 1000) < 3000) return t;
      await sleep(150);
    }
    throw new Error('นาฬิกาแอปไม่ตาม ' + target);
  }

  async stop() {
    this.db.close();
    await this.compose('down', '-v', '-t', '1');
  }
}
