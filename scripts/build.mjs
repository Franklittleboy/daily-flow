import { readFileSync } from "node:fs";
import { build } from "esbuild";
import calendarAuth from "../src/google-calendar-auth.js";

let googleClient = null;
if (process.env.DAILYFLOW_GOOGLE_CLIENT_JSON) {
  try {
    const json = readFileSync(process.env.DAILYFLOW_GOOGLE_CLIENT_JSON, "utf8");
    googleClient = calendarAuth.parseClient(JSON.parse(json));
  } catch {
    throw new Error("无法打包 Google 客户端。请检查文件路径和 Google Cloud 下载的桌面应用 JSON。");
  }
}

await build({
  entryPoints: ["src/obsidian-plugin.js"],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "es2020",
  external: ["obsidian"],
  define: { DAILYFLOW_GOOGLE_DESKTOP_CLIENT: JSON.stringify(googleClient) },
  outfile: "main.js",
  banner: {
    js: "/* DailyFlow Obsidian plugin */"
  },
  footer: {
    js: "module.exports.default = module.exports;"
  }
});
