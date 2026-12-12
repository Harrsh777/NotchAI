import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { fileReader, type Reader } from "./crypto";
import { ConflictError, type Backend, type Header, type LocalState, type LocalStore } from "./store";

/** A vault in a folder: the same interface as the cloud, used by tests and for developing without a server. */
export class FolderBackend implements Backend {
  private ver = 0;
  constructor(
    private dir: string,
    /** Stands in for the server-held pepper. */
    private secret: () => Promise<Buffer> = async () => Buffer.alloc(32, 7),
  ) {}

  private f = (n: string) => join(this.dir, n);
  private info = async () => ({ usedBytes: 0, quotaBytes: 100 * 1024 * 1024, plan: "free" });
  private async put(name: string, data: Buffer) {
    await mkdir(join(this.dir, "blobs"), { recursive: true });
    const tmp = `${this.f(name)}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, this.f(name));
  }

  async readHeader() {
    try {
      const j = JSON.parse(await readFile(this.f("vault.json"), "utf8")) as { header: Header; version: number };
      return { header: j.header, version: j.version, info: await this.info() };
    } catch {
      return { header: null, version: 0 as const, info: await this.info() };
    }
  }
  async writeHeader(h: Header, version: number) {
    const cur = (await this.readHeader()).version;
    if (cur !== version) throw new ConflictError();
    await this.put("vault.json", Buffer.from(JSON.stringify({ header: h, version: version + 1 })));
    return version + 1;
  }
  pepper = () => this.secret();
  async readIndex() {
    try {
      const j = JSON.parse(await readFile(this.f("index.meta"), "utf8")) as { ver: number };
      return { buf: await readFile(this.f("index.nvf")), ver: j.ver };
    } catch {
      return null;
    }
  }
  async writeIndex(buf: Buffer, ver: number) {
    const cur = (await this.readIndex())?.ver ?? 0;
    if (cur !== ver) throw new ConflictError();
    await this.put("index.nvf", buf);
    await this.put("index.meta", Buffer.from(JSON.stringify({ ver: ver + 1 })));
    return ver + 1;
  }
  async putBlobFile(id: string, path: string) {
    await mkdir(join(this.dir, "blobs"), { recursive: true });
    await copyFile(path, this.f(`blobs/${id}.nvf`));
  }
  putBlob = (id: string, buf: Buffer) => this.put(`blobs/${id}.nvf`, buf);
  readBlob = (id: string) => readFile(this.f(`blobs/${id}.nvf`));
  reader = (id: string): Promise<Reader> => fileReader(this.f(`blobs/${id}.nvf`));
  removeBlob = (id: string) => rm(this.f(`blobs/${id}.nvf`), { force: true });
  destroy = () => rm(this.dir, { recursive: true, force: true });
  size = async (id: string) => (await stat(this.f(`blobs/${id}.nvf`))).size;
}

/** Wrong-PIN counter and the Hello wrap, as one small file per vault in `dir` (this PC only). */
export class FileLocalStore implements LocalStore {
  constructor(private dir: string) {}
  private f = (id: string) => join(this.dir, `${id.replace(/[^A-Za-z0-9-]/g, "")}.json`);
  async read(id: string): Promise<LocalState> {
    try {
      return { failed: 0, until: 0, hello: null, ...JSON.parse(await readFile(this.f(id), "utf8")) };
    } catch {
      return { failed: 0, until: 0, hello: null };
    }
  }
  async write(id: string, s: LocalState) {
    await mkdir(this.dir, { recursive: true });
    const tmp = `${this.f(id)}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(s));
    await rename(tmp, this.f(id));
  }
  clear = (id: string) => rm(this.f(id), { force: true });
}
