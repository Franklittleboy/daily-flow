const { formatLocalDate } = require("./core");
const { directory, writerId, parseMonth } = require("./monthly-records");

const day = 86400000;
const marker = /^---\r?\nid: (task-[a-z0-9-]+)\r?\ndailyFlowDeleted: true\r?\n---\r?\n?$/;

// A task first becomes a deletion marker at its original path. Keep it through
// a second sync window after the monthly copy arrives, even after a restart.
async function archiveDeletions({ app, records }, idle, now = Date.now()) {
  const vault = app.vault;
  if (!idle() || !vault.trash) return;
  const published = new Map(), groups = new Map();
  for (const [path, record] of records) {
    for (const id of record.deletions || []) published.set(id, path);
  }
  let remaining = 32;
  for (const [path, record] of records) {
    const id = record.deleted;
    if (!id || !/^DailyFlow\/Tasks\/[^/]+\.md$/.test(path) || marker.exec(record.text)?.[1] !== id) continue;
    const file = vault.getAbstractFileByPath(path);
    const modified = file?.stat?.mtime;
    if (!(modified > 0 && modified <= now - day)) continue;
    if (!idle()) return;
    const copy = published.get(id);
    if (copy) {
      const archive = vault.getAbstractFileByPath(copy);
      if (!(archive?.stat?.mtime > 0 && archive.stat.mtime <= now - day)) continue;
      if (await vault.read(archive) !== records.get(copy).text || !idle()) continue;
      if (await vault.read(file) !== record.text || file.stat.mtime !== modified || !idle() ||
          vault.getAbstractFileByPath(path) !== file || vault.getAbstractFileByPath(copy) !== archive) continue;
      await vault.trash(file, true);
    } else {
      if (await vault.read(file) !== record.text || file.stat.mtime !== modified) continue;
      const month = formatLocalDate(new Date(modified)).slice(0, 7);
      if (!groups.has(month)) groups.set(month, []);
      groups.get(month).push(id);
    }
    if (!--remaining) break;
  }
  if (!groups.size || !idle()) return;
  const device = writerId(app);
  if (!device) return;
  if (!vault.getAbstractFileByPath(directory)) await vault.createFolder(directory);
  for (const [month, ids] of groups) {
    if (!idle()) return;
    const path = directory + "/deleted-" + month + "-" + device + ".json";
    const file = vault.getAbstractFileByPath(path);
    const prior = records.get(path);
    if (Boolean(file) !== Boolean(prior)) continue;
    const text = JSON.stringify({ version: 1, month, deleted: [...(prior?.deletions || []), ...ids] });
    parseMonth(path, text);
    if (file) {
      await vault.process(file, current => {
        if (!idle() || current !== prior.text) throw Error("归集文件正在同步");
        return text;
      });
    } else await vault.create(path, text);
    const saved = vault.getAbstractFileByPath(path);
    if (!saved || await vault.read(saved) !== text) throw Error("删除标记归集校验失败");
  }
}

module.exports = { archiveDeletions };
