const { dateLabel } = require("./holiday-labels");
const { formatLocalDate, addDays, lunarParts, createLunarFormatter } = require("./core");

const HOLIDAYS = "https://ical.muhan.org/";
const KEY = "daily-flow-public-calendars";
const HOUR = 3600000;

function publicUrl(input) {
  let url;
  try { url = new URL(input.trim().replace(/^webcal:/i, "https:")); } catch {}
  if (url?.protocol !== "https:" || url.username || url.password) {
    throw Error("请填写 HTTPS 或 webcal 的公开 ICS 地址，不支持登录凭证。");
  }
  url.hash = "";
  return url.href;
}

function unescapeText(text) {
  return text.replace(/\\([nN,;\\])/g, (_, c) => /n/i.test(c) ? " " : c).trim();
}

// Calendar dates are floating days. Only timed entries are converted to device time.
function readTime({ value, zone }, zones) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value);
  if (!m) throw Error("日期格式无效");
  const [, year, month, day, h, min, sec, utc] = m;
  const iso = year + "-" + month + "-" + day + "T" + (h || "00") + ":" + (min || "00") + ":" + (sec || "00");
  const instant = new Date(iso + "Z");
  if (instant.toISOString().slice(0, 19) !== iso) throw Error("日期无效");
  if (utc) return instant;
  if (!h || !zone) return new Date(iso);
  if (!zones.has(zone)) zones.set(zone, new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  }));
  let result = instant;
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(zones.get(zone).formatToParts(result).map(part => [part.type, part.value]));
    const diff = instant.getTime() - Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    if (!diff) return result;
    result = new Date(result.getTime() + diff);
  }
  throw Error("时区无效");
}

function eventDays(fields, zones, chinese) {
  const title = unescapeText(fields.SUMMARY?.value || "").slice(0, 300);
  if (!title || !fields.DTSTART || fields.RRULE || fields.RDATE) throw Error("不支持的日程");
  const start = readTime(fields.DTSTART, zones);
  const allDay = !fields.DTSTART.value.includes("T");
  let end = null;
  if (fields.DTEND) {
    end = readTime(fields.DTEND, zones);
    const endAllDay = !fields.DTEND.value.includes("T");
    if (end <= start || allDay !== endAllDay) throw Error("结束时间无效");
  } else if (fields.DURATION) {
    const duration = /^P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/.exec(fields.DURATION.value);
    if (!duration || (allDay && duration[0].includes("T"))) throw Error("时长无效");
    const [, weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0] = duration;
    end = addDays(start, weeks * 7 + Number(days));
    end.setTime(end.getTime() + hours * HOUR + minutes * 60000 + seconds * 1000);
    if (!(end > start)) throw Error("时长无效");
  }
  if (chinese) {
    const mark = title.endsWith("假期") ? "休" : title.endsWith("补班") ? "班" : "";
    if (!allDay || !mark) throw Error("未知假期");
    return [{ date: formatLocalDate(start), title, mark }];
  }
  const days = [];
  for (let d = new Date(start); ; d = addDays(d, 1)) {
    d.setHours(0, 0, 0, 0);
    if (end && d >= end) break;
    if (days.length >= 366) throw Error("日程过长");
    const item = { date: formatLocalDate(d), title };
    if (!allDay) {
      item.start = days.length ? 0 : start.getHours() * 60 + start.getMinutes();
      if (end) item.end = end >= addDays(d, 1) ? 1440 : end.getHours() * 60 + end.getMinutes();
    }
    days.push(item);
    if (!end) break;
  }
  return days;
}

function parseCalendar(text, chinese = false) {
  if (typeof text !== "string" || text.length > 2000000) throw Error("订阅内容为空或过大。");
  const lines = text.trim().replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const invalid = () => { throw Error("无法识别日历，请检查是否为有效的 ICS 订阅地址。"); };
  if (lines.shift()?.toUpperCase() !== "BEGIN:VCALENDAR" || lines.pop()?.toUpperCase() !== "END:VCALENDAR") invalid();
  const events = [], seen = new Set(), zones = new Map();
  let fields, name = "", skipped = 0, nested = 0;
  for (const line of lines) {
    const split = line.indexOf(":");
    if (split < 1) continue;
    const header = line.slice(0, split);
    const key = header.split(";")[0].toUpperCase();
    const value = line.slice(split + 1);
    if (key === "BEGIN" && value.toUpperCase() === "VEVENT") {
      if (fields) invalid();
      fields = Object.create(null);
    } else if (!fields) {
      if (key === "X-WR-CALNAME") name = unescapeText(value).slice(0, 60);
    } else if (key === "BEGIN") nested++;
    else if (key === "END" && nested) nested--;
    else if (key === "END" && value.toUpperCase() === "VEVENT") {
      const event = fields;
      fields = null;
      if (event.STATUS?.value.toUpperCase() === "CANCELLED") continue;
      const id = event.UID?.value;
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      try { events.push(...eventDays(event, zones, chinese)); }
      catch { skipped++; }
      if (events.length > 5000) throw Error("按天展开后超过 5000 条，请选择较小的日历。");
    } else if (!nested) {
      fields[key] = { value, zone: /;TZID="?([^";]+)/i.exec(header)?.[1] };
    }
  }
  if (fields || (chinese && (!events.length || skipped))) invalid();
  if (!events.length && skipped) throw Error("没有可显示的日程，暂不支持未展开的重复规则或特殊时区。");
  return { name, events, skipped };
}

class Subscriptions {
  constructor(app, request, changed) {
    this.app = app;
    this.request = request;
    this.changed = changed;
    this.pending = new Map();
    this.failed = new Map();
    const cached = app.loadLocalStorage(KEY);
    this.feeds = Array.isArray(cached) ? cached.filter(feed => {
      try { return Array.isArray(feed.events) && publicUrl(feed.url) === feed.url; }
      catch { return false; }
    }) : [];
    // A stored empty list is an explicit opt-out. Only a missing cache is new.
    if (cached == null) this.feeds.push({ url: HOLIDAYS, name: "中国节假日安排", events: [], updated: 0 });
    this.index();
  }

  index() {
    this.holidays = new Map();
    this.events = new Map();
    for (const feed of this.feeds) {
      for (const item of feed.events) {
        if (!item?.date || !item.title) continue;
        if (item.mark) this.holidays.set(item.date, item);
        else {
          if (!this.events.has(item.date)) this.events.set(item.date, []);
          this.events.get(item.date).push({ ...item, calendar: feed.name });
        }
      }
    }
  }

  label(date) {
    if (!this.holidays.size) return {};
    this.formatter ||= createLunarFormatter();
    const { month, day } = lunarParts(date, this.formatter);
    return dateLabel(date, month + day, this.holidays.get(date));
  }

  decorate(number, date, note) {
    const { mark, title, term, festival } = this.label(date);
    if (mark) {
      number.dataset.holiday = mark;
      number.title = title;
      number.setAttribute("aria-label", date + " " + title);
    }
    if (note && (festival || term)) {
      note.textContent = festival || term;
      if (festival) note.classList.add("daily-flow-festival");
    }
  }

  save(feeds) {
    try { this.app.saveLocalStorage(KEY, feeds); }
    catch { throw Error("本机缓存空间不足，无法保存日历。"); }
    this.feeds = feeds;
    this.index();
    this.changed();
  }

  remove(url) {
    this.save(this.feeds.filter(feed => feed.url !== url));
    this.pending.delete(url);
    this.failed.delete(url);
  }

  updateDue() {
    for (const feed of this.feeds) {
      const interval = feed.url === HOLIDAYS ? 7 * 24 * HOUR : 6 * HOUR;
      if (Date.now() - feed.updated >= interval && Date.now() - (this.failed.get(feed.url) || 0) >= HOUR) {
        this.refresh(feed.url).catch(() => {});
      }
    }
  }

  async refresh(input) {
    const url = publicUrl(input);
    if (this.pending.has(url)) return this.pending.get(url);
    const request = this.download(url).then(result => {
      if (this.pending.get(url) !== request) return;
      const feed = { url, ...result, name: result.name || new URL(url).hostname, updated: Date.now() };
      const feeds = this.feeds.slice();
      const index = feeds.findIndex(item => item.url === url);
      if (index < 0) feeds.push(feed);
      else feeds[index] = feed;
      this.save(feeds);
      this.failed.delete(url);
    }).catch(error => {
      if (this.pending.get(url) !== request) return;
      this.failed.set(url, Date.now());
      throw error;
    }).finally(() => {
      if (this.pending.get(url) === request) this.pending.delete(url);
    });
    this.pending.set(url, request);
    return request;
  }

  async download(url) {
    let timer, response;
    try {
      response = await Promise.race([
        this.request({ url, throw: false, headers: { Accept: "text/calendar, */*" } }),
        new Promise((_, reject) => { timer = setTimeout(reject, 20000); })
      ]);
      if (response.status !== 200) throw Error();
    } catch { throw Error("订阅请求失败，请检查网络和公开日历地址。"); }
    finally { clearTimeout(timer); }
    return parseCalendar(response.text, url === HOLIDAYS);
  }
}

module.exports = { HOLIDAYS, Subscriptions, parseCalendar, publicUrl };
