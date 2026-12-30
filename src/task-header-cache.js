// Cache parsed YAML only. File timestamps and sizes alone are not authoritative
// after sync. Always read the current file and compare its complete header.
async function readHeaders(app) {
  const vault = app.appId || app.vault.getName?.();
  if (!vault || !globalThis.indexedDB) return;
  const entries = new Map();
  let dirty = false;
  const db = await new Promise(resolve => {
    let blocked = false;
    const request = indexedDB.open("daily-flow-task-headers-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("headers");
    request.onerror = request.onblocked = () => { blocked = true; resolve(null); };
    request.onsuccess = () => blocked ? request.result.close() : resolve(request.result);
  });
  if (!db) return;
  db.onversionchange = () => db.close();
  try {
    const old = await new Promise(resolve => {
      const request = db.transaction("headers").objectStore("headers").get(vault);
      request.onerror = () => resolve(null);
      request.onsuccess = () => resolve(request.result);
    });
    return {
      parse(path, header, parseYaml) {
        const cached = old instanceof Map && old.get(path);
        const hit = cached?.header === header && typeof cached.fields?.id === "string" &&
          (typeof cached.fields.title === "string" || cached.fields.dailyFlowDeleted === true);
        const fields = hit ? cached.fields : parseYaml(header);
        if (!hit) dirty = true;
        entries.set(path, { header, fields });
        return fields;
      },
      finish(success) {
        try {
          if (success && (dirty || entries.size !== old?.size)) {
            db.transaction("headers", "readwrite").objectStore("headers").put(entries, vault);
          }
        } catch { /* Private mode or a quota error must not block startup. */ }
        finally { db.close(); }
      }
    };
  } catch {
    db.close();
  }
}

// If the browser storage service stalls, continue with the vault files.
async function openHeaders(app) {
  if (!globalThis.indexedDB) return;
  const pending = readHeaders(app).catch(() => null);
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), 150); });
  const result = await Promise.race([pending, timeout]);
  clearTimeout(timer);
  if (!result) pending.then(cache => cache?.finish(false));
  return result;
}

module.exports = { openHeaders };
