// Offline only. Read an immutable backup and produce a separate, verified
// DailyFlow directory. Never move/remove originals or install the result.
import { copyFile, mkdir, readFile, readdir, realpath, stat, writeFile, lstat, utimes } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { formatLocalDate } from "../src/core.js";
import { validDate } from "../src/habits.js";
import { validSession, parseMonth } from "../src/monthly-records.js";

async function inventory(root, dir = "") {
  const files = [];
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const path = dir ? dir + "/" + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...await inventory(root, path));
    else if (entry.isFile()) files.push(path);
    else throw Error("归集源含链接或特殊文件，已停止");
  }
  return files.sort();
}

export async function compactHistory(source, output, now = new Date(), { all = false } = {}) {
  const root = await realpath(source);
  if (JSON.parse(await readFile(join(root, "storage.json"), "utf8")).version !== 1) throw Error("不支持的存储版本");
  const before = all ? null : formatLocalDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
  const files = await inventory(root);
  const existing = new Set(files);
  const groups = new Map(), originals = new Map();
  const focusIds = new Set(), deletedIds = new Set();
  for (const path of files) {
    const full = join(root, path);
    const day = /^Habits\/([a-zA-Z0-9-]+)\/(\d{4}-\d{2}-\d{2})\.json$/.exec(path);
    let target, text, row, type, month;
    if (day && validDate(day[2]) && (all || day[2].slice(0, 7) < before)) {
      month = day[2].slice(0, 7);
      target = "Habits/" + day[1] + "/" + month + ".json";
      text = await readFile(full, "utf8");
      row = JSON.parse(text);
      if (!row || typeof row !== "object" || Array.isArray(row) ||
          (row.status && !["done", "skip", "partial", "miss"].includes(row.status)) ||
          (row.amount !== undefined && (!Number.isFinite(row.amount) || row.amount < 0)) ||
          [row.mood, row.note].some(v => v !== undefined && typeof v !== "string")) throw Error("打卡记录格式错误");
      type = "days";
    } else if (/^Focus\/(?:\d{4}\/(?:\d{2}-\d{2}\/)?)?[^/]+\.json$/.test(path)) {
      text = await readFile(full, "utf8");
      row = JSON.parse(text);
      if (!validSession(row) || focusIds.has(row.id)) throw Error("专注记录格式错误或 ID 重复");
      focusIds.add(row.id);
      month = formatLocalDate(new Date(row.startedAt)).slice(0, 7);
      type = "focus";
      target = "Archive/focus-" + month + "-history.json";
    } else if (/^Tasks\/[^/]+\.md$/.test(path)) {
      // Only the exact two-field tombstone produced by VaultStore is eligible.
      const info = await stat(full);
      if (info.size > 256) continue;
      text = await readFile(full, "utf8");
      const marker = /^---\r?\nid: (task-[a-z0-9-]+)\r?\ndailyFlowDeleted: true\r?\n---\r?\n?$/.exec(text);
      if (!marker) continue;
      row = marker[1];
      if (deletedIds.has(row)) throw Error("删除标记 ID 重复");
      deletedIds.add(row);
      month = formatLocalDate(info.mtime).slice(0, 7);
      type = "deleted";
      target = "Archive/deleted-" + month + ".json";
    } else continue;
    // Never modify a previously published archive or absorb later corrections.
    if ((!all && month >= before) || existing.has(target)) continue;
    if (!groups.has(target)) groups.set(target, { version: 1, month, ...(day ? { id: day[1], days: {} } : { [type]: [] }) });
    const group = groups.get(target);
    if (day) group.days[day[2]] = row;
    else group[type].push(row);
    originals.set(path, text);
  }
  const summary = { before, files: files.length, grouped: originals.size, archives: groups.size,
    result: files.length - originals.size + groups.size };
  if (!output) return summary;
  const dest = join(await realpath(dirname(resolve(output))), basename(resolve(output)));
  const rel = relative(root, dest);
  if (!rel || (!rel.startsWith(".." + sep) && rel !== ".." && !isAbsolute(rel))) throw Error("输出目录不得在源目录内");
  await mkdir(dest, { mode: 0o700 });
  for (const [path, group] of groups) {
    const full = join(dest, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, JSON.stringify(group, null, 2), { flag: "wx", mode: 0o600 });
    const text = await readFile(full, "utf8");
    if (!group.days) parseMonth("DailyFlow/" + path, text);
    if (!isDeepStrictEqual(JSON.parse(text), group)) throw Error("归集校验失败");
  }
  for (const path of files) {
    const from = join(root, path), to = join(dest, path);
    if (originals.has(path)) {
      if (await readFile(from, "utf8") !== originals.get(path)) throw Error("归集期间数据有变化，请重新导出");
      continue;
    }
    await mkdir(dirname(to), { recursive: true });
    await copyFile(from, to, constants.COPYFILE_EXCL);
    const info = await lstat(from);
    if (!info.isFile() || !(await readFile(from)).equals(await readFile(to))) throw Error("副本校验失败");
    await utimes(to, info.atime, info.mtime);
  }
  if (!isDeepStrictEqual(files, await inventory(root)) || (await inventory(dest)).length !== summary.result) {
    throw Error("目录内容已变化，请重新导出");
  }
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [source, ...args] = process.argv.slice(2);
  const all = args[0] === "--all";
  if (all) args.shift();
  if (!source || (args.length && (args.length !== 2 || args[0] !== "--output" || !args[1]))) {
    throw Error("用法：node scripts/compact-history.mjs 备份中的DailyFlow目录 [--all] [--output 全新目录]");
  }
  console.log(await compactHistory(source, args[1], new Date(), { all }));
}
