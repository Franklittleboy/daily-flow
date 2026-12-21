// 32-unit artwork keeps the 16px statistics and 12px list icons aligned.
const symbols = {
  "map-pin-check": ["#5dd9b1", "M6.5 23a13.5 13.5 0 1 1 19 0L18 30.5Q16 32.5 14 30.5Z", "M11 14l3.5 3.5L22 10"],
  zap: ["#6d8efc", "M9 1h14l-4.5 10H26L11 30l1.5-12L5 17Z"],
  percent: ["#ffb068", "M31 16a15 15 0 1 1-30 0 15 15 0 1 1 30 0", "M20.5 8.5l-9 15M12 10h.1M20 22h.1"],
  flame: ["#fe6f6f", "M13 31C-8 22 13 12 13 0Q20 3 20 13Q22 13 22 10C34 24 25 29 18 31C24 24 13 23 15 16Q6 23 13 31"],
  "chart-column": ["#948de5", "M6 2H26Q30 2 30 6V26Q30 30 26 30H6Q2 30 2 26V6Q2 2 6 2", "M9 21v3M16 12v12M23 17v7"],
  "chart-no-axes-column": ["#948de5", "M3 17h6v8H3ZM13 11h6v14h-6ZM23 3h6v22h-6ZM3 29h26"]
};

function statIcon(name, inactive = false) {
  const [color, shape, mark] = symbols[name];
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("aria-hidden", "true");
  svg.style.color = inactive ? "var(--habit-soft)" : color;
  function path(d, fill, stroke, width) {
    const part = document.createElementNS(ns, "path");
    part.setAttribute("d", d);
    part.setAttribute("fill", fill);
    part.setAttribute("stroke", stroke);
    part.setAttribute("stroke-width", width);
    part.setAttribute("stroke-linejoin", "round");
    part.setAttribute("stroke-linecap", "round");
    svg.append(part);
  }
  path(shape, "currentColor", "currentColor", name === "zap" || name === "chart-no-axes-column" ? 2 : 0);
  if (mark) path(mark, "none", "white", name === "chart-column" ? 4 : 3);
  return svg;
}

const moodIcons = { laugh: "", smile: "😊", meh: "😐", frown: "😞", angry: "😠" };

function moodIcon(id) {
  const icon = document.createElement("span");
  icon.className = "dfh-mood" + (id === "laugh" ? " is-happy" : "");
  icon.textContent = Object.hasOwn(moodIcons, id) ? moodIcons[id] : id;
  return icon;
}

module.exports = { statIcon, moodIcon };
