import net from 'node:net';

const enc = (o) => {
  const parts = [];
  for (const [k, v] of Object.entries(o)) {
    if (v === undefined) continue;
    const key = Buffer.from(k + '\0');
    const add = (type, ...rest) => parts.push(Buffer.from([type]), key, ...rest);
    if (v === null) add(10);
    else if (typeof v === 'boolean') add(8, Buffer.from([v ? 1 : 0]));
    else if (typeof v === 'string') {
      const s = Buffer.from(v + '\0'), l = Buffer.alloc(4);
      l.writeInt32LE(s.length);
      add(2, l, s);
    } else if (typeof v === 'number') {
      if (Number.isInteger(v) && Math.abs(v) < 2 ** 31) {
        const b = Buffer.alloc(4);
        b.writeInt32LE(v);
        add(16, b);
      } else {
        const b = Buffer.alloc(8);
        b.writeDoubleLE(v);
        add(1, b);
      }
    } else if (Array.isArray(v)) add(4, enc(Object.fromEntries(v.entries())));
    else add(3, enc(v));
  }
  const body = Buffer.concat(parts), out = Buffer.alloc(body.length + 5);
  out.writeInt32LE(out.length);
  body.copy(out, 4);
  return out;
};

const dec = (b, start = 0, isArray = false) => {
  const end = start + b.readInt32LE(start) - 1, out = isArray ? [] : {};
  let p = start + 4;
  while (p < end) {
    const type = b[p++], z = b.indexOf(0, p), key = b.toString('utf8', p, z);
    p = z + 1;
    let v;
    if (type === 1) { v = b.readDoubleLE(p); p += 8; }
    else if (type === 2) { const n = b.readInt32LE(p); v = b.toString('utf8', p + 4, p + 3 + n); p += 4 + n; }
    else if (type === 3 || type === 4) { v = dec(b, p, type === 4); p += b.readInt32LE(p); }
    else if (type === 5) { const n = b.readInt32LE(p); v = `<binary ${n}>`; p += 5 + n; }
    else if (type === 7) { v = b.toString('hex', p, p + 12); p += 12; }
    else if (type === 8) v = b[p++] === 1;
    else if (type === 9) { v = new Date(Number(b.readBigInt64LE(p))).toISOString(); p += 8; }
    else if (type === 10) v = null;
    else if (type === 16) { v = b.readInt32LE(p); p += 4; }
    else if (type === 17 || type === 18) { v = Number(b.readBigInt64LE(p)); p += 8; }
    else throw new Error('BSON type ' + type);
    isArray ? out.push(v) : (out[key] = v);
  }
  return out;
};

export class Mongo {
  constructor(port) {
    this.port = port;
    this.tail = Promise.resolve();
    this.id = 0;
  }

  async open() {
    if (this.socket && !this.socket.destroyed) return;
    await new Promise((ok, no) => {
      const s = net.connect(this.port, '127.0.0.1', ok);
      let buf = Buffer.alloc(0);
      s.setNoDelay(true);
      s.on('error', (e) => { this.wait?.no(e); no(e); });
      s.on('close', () => this.wait?.no(new Error('mongo connection closed')));
      s.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        while (buf.length > 4 && buf.length >= buf.readInt32LE(0)) {
          const n = buf.readInt32LE(0), doc = dec(buf, 21);
          buf = buf.subarray(n);
          const w = this.wait;
          this.wait = null;
          w?.ok(doc);
        }
      });
      this.socket = s;
    });
  }

  cmd(command, db = 'a') {
    const run = async () => {
      await this.open();
      const doc = enc({ ...command, $db: db }), head = Buffer.alloc(21);
      head.writeInt32LE(21 + doc.length, 0);
      head.writeInt32LE(++this.id, 4);
      head.writeInt32LE(2013, 12);
      const r = await new Promise((ok, no) => {
        this.wait = { ok, no };
        this.socket.write(Buffer.concat([head, doc]));
      });
      if (r.ok !== 1 || r.writeErrors) throw new Error('mongo: ' + JSON.stringify(r).slice(0, 300));
      return r;
    };
    const p = this.tail.then(run, run);
    this.tail = p.catch(() => {});
    return p;
  }

  async events() {
    const r = await this.cmd({ find: 'a', filter: {}, hint: { $natural: 1 }, batchSize: 100000, singleBatch: true });
    return r.cursor.firstBatch;
  }

  async replace(docs) {
    await this.cmd({ delete: 'a', deletes: [{ q: {}, limit: 0 }] });
    if (docs.length) await this.cmd({ insert: 'a', documents: docs });
  }

  close() {
    this.wait = null;
    this.socket?.destroy();
  }
}
