const directory = "DailyFlow/Calendar/Feishu";
const encoder = new TextEncoder();

// One file per schedule avoids replacing another device's unrelated changes.
// The app secret is shared by the user's devices. OAuth tokens stay device-local.
class FeishuLinks {
  constructor(adapter, prefix, key) {
    this.adapter = adapter;
    this.prefix = directory + "/" + prefix + "-";
    this.key = key;
    this.known = new Map();
  }

  static async open(adapter, client, calendarId) {
    const scope = JSON.stringify(["daily-flow-feishu-v1", client.client_id, calendarId]);
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(scope));
    const prefix = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const material = await crypto.subtle.importKey("raw", encoder.encode(client.client_secret), "HKDF", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: digest,
      info: encoder.encode("event-links") }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    return new FeishuLinks(adapter, prefix, key);
  }

  path(id) { return this.prefix + id + ".json"; }

  async read(id) {
    try {
      const path = this.path(id);
      const { iv, bytes } = JSON.parse(await this.adapter.read(path));
      const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(iv),
        additionalData: encoder.encode(path) }, this.key, new Uint8Array(bytes));
      const { taskId, eventId, createKey } = JSON.parse(new TextDecoder().decode(plaintext));
      if (!taskId || !eventId || typeof taskId !== "string" || typeof eventId !== "string") throw new Error();
      if (createKey && !/^[a-f0-9]{64}$/.test(createKey)) throw new Error();
      return createKey ? { taskId, eventId, createKey } : { taskId, eventId };
    } catch {
      throw new Error("飞书日程对应文件读取失败，请检查两端的应用凭证是否一致并等待文件同步完成。");
    }
  }

  async save(id, { taskId, eventId, createKey }) {
    if (this.known.get(id) === eventId) return;
    for (const folder of ["DailyFlow/Calendar", directory]) {
      if (!await this.adapter.exists(folder)) await this.adapter.mkdir(folder);
    }
    const path = this.path(id);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(path) },
      this.key, encoder.encode(JSON.stringify({ taskId, eventId, createKey })));
    await this.adapter.write(path, JSON.stringify({ iv: Array.from(iv), bytes: Array.from(new Uint8Array(bytes)) }));
    this.known.set(id, eventId);
  }

  async remove(id) {
    const path = this.path(id);
    if (await this.adapter.exists(path)) await this.adapter.remove(path);
    this.known.delete(id);
  }

  // Another device can replace an event while this device still has its old ID cached.
  async beforeChange(id, entry) {
    if (!entry.eventId || !this.known.has(id) || !await this.adapter.exists(this.path(id))) return entry;
    const link = await this.read(id);
    if (link.taskId !== entry.taskId) throw new Error("飞书日程与待办编号不匹配。");
    if (link.eventId === entry.eventId || link.eventId === entry.replaces) return entry;
    this.known.set(id, link.eventId);
    return link;
  }

  async reconcile(ledger, tasks, hash, store) {
    const byId = new Map(tasks.map(task => [task.id, task]));
    const files = await this.adapter.exists(directory) ? (await this.adapter.list(directory)).files : [];
    const present = new Set();
    for (const path of files) {
      if (!path.startsWith(this.prefix)) continue;
      const name = path.slice(this.prefix.length);
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      const id = name.slice(0, -5);
      present.add(id);
      if (this.known.has(id) && ledger[id]?.eventId === this.known.get(id)) continue;
      const link = await this.read(id);
      if (ledger[id]?.taskId && ledger[id].taskId !== link.taskId) throw new Error("飞书日程与待办编号不匹配。");
      // An old synced link must not overwrite a pending recovery after a lost response.
      if (ledger[id]?.replaces === link.eventId) continue;
      // Remotely Save can deliver a link before the corresponding task edit.
      const task = byId.get(link.taskId);
      if (!ledger[id]) {
        if (!task && !store?.hasTaskRecord(link.taskId)) continue;
        if (task && (!task.schedule || await hash(task.id + "/" + task.schedule.key) !== id)) continue;
      }
      if (ledger[id]?.eventId !== link.eventId) ledger[id] = link;
      this.known.set(id, link.eventId);
    }
    // Publish existing desktop bindings when upgrading from 1.0.0.
    for (const [id, entry] of Object.entries(ledger)) {
      if (entry.eventId && !present.has(id) && !this.known.has(id) && byId.get(entry.taskId)?.schedule) {
        await this.save(id, entry);
      }
    }
  }
}

module.exports = { FeishuLinks };
