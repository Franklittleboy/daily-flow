// A task retains its original zone even when opened on a computer in another zone.
function timestamp({ dateTime, timeZone }) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const target = Date.parse(dateTime + "Z");
  let instant = target;
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = Object.fromEntries(format.formatToParts(instant).map(part => [part.type, part.value]));
    const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    if (local === target) return instant / 1000;
    instant += target - local;
  }
  throw new Error("待办时间落在夏令时跳过的时段，请调整时间。");
}

module.exports = { timestamp };
