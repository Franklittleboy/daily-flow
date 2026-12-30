const { formatLocalDate } = require("./core");
const directory = "DailyFlow/Archive";
const pattern = /^DailyFlow\/Archive\/(focus|deleted)-(\d{4}-(?:0[1-9]|1[0-2]))(?:-([a-z0-9-]+))?\.json$/;

function validSession(session) {
  return typeof session?.id === "string" && session.id && Number.isFinite(Date.parse(session.startedAt)) &&
    Number.isFinite(Date.parse(session.endedAt));
}

function parseMonth(path, text) {
  const [, type, month, device] = pattern.exec(path);
  const data = JSON.parse(text);
  const rows = data?.[type];
  if (data?.version !== 1 || month !== data.month || (type === "focus" && !device) ||
      !Array.isArray(rows) || !rows.length ||
      !rows.every(type === "focus" ? validSession : id => typeof id === "string" && id.length > 0) ||
      new Set(rows.map(row => type === "focus" ? row.id : row)).size !== rows.length) {
    throw Error("月度记录格式错误 " + path);
  }
  return type === "focus" ? { text, sessions: rows } : { text, deletions: rows };
}

// Never share the writer ID through the vault. If local persistence is unavailable
// the original per-session writer can still save the completed focus.
function writerId(app) {
  const key = "daily-flow-focus-writer";
  try {
    let device = app.loadLocalStorage(key);
    if (!device) {
      device = crypto.randomUUID();
      app.saveLocalStorage(key, device);
      if (app.loadLocalStorage(key) !== device) return;
    }
    if (/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(device)) return device;
  } catch {
    return;
  }
}

function writerPath(app, item, automatic) {
  if (!automatic && app.loadLocalStorage("daily-flow-monthly-focus") !== true) return;
  const device = writerId(app);
  if (!device) return;
  const month = formatLocalDate(new Date(item.startedAt)).slice(0, 7);
  return directory + "/focus-" + month + "-" + device + ".json";
}

module.exports = { directory, pattern, parseMonth, writerPath, writerId, validSession };
