// Solar terms from the Hong Kong Observatory's Gregorian-Lunar conversion tables.
const terms = "小寒 大寒 立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至".split(" ");
const termDays = {
  2025: [5,20, 3,18, 5,20, 4,20, 5,21, 5,21, 7,22, 7,23, 7,23, 8,23, 7,22, 7,21],
  2026: [5,20, 4,18, 5,20, 5,20, 5,21, 5,21, 7,23, 7,23, 7,23, 8,23, 7,22, 7,22],
  2027: [5,20, 4,19, 6,21, 5,20, 6,21, 6,21, 7,23, 8,23, 8,23, 8,23, 7,22, 7,22]
};
const fixed = { "01-01": "元旦", "05-01": "劳动节", "10-01": "国庆节", "12-24": "平安夜", "12-25": "圣诞节" };
const traditional = { 正月1: "春节", 正月15: "元宵节", 五月5: "端午节", 七月7: "七夕",
  八月15: "中秋节", 九月9: "重阳节", 腊月8: "腊八节", 腊月23: "北小年" };

function dateLabel(date, lunar, holiday) {
  const [year, month, day] = date.split("-").map(Number);
  const index = (month - 1) * 2 + (day > 15 ? 1 : 0);
  const term = termDays[year]?.[index] === day ? terms[index] : "";
  const festival = traditional[lunar] || fixed[date.slice(5)] || (term === "清明" ? "清明节" : "");
  return { ...holiday, festival, term };
}

module.exports = { dateLabel };
