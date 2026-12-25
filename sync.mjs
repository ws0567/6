import fs from "node:fs";

const HOST = ["www", "pilio", "idv", "tw"].join(".");
const LATEST_URL = ["https:", "", HOST, "main_ltohk.asp"].join("/");
const DRAWLIST_BASE = ["https:", "", HOST, "ltohk", "drawlist", "drawlist.asp"].join("/");
const OUT_FILE = "hkjc-latest.json";

const pad = (n) => String(n).padStart(2, "0");

async function fetchHtml(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      Referer: LATEST_URL,
    },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const decoder = new TextDecoder(ct.includes("big5") ? "big5" : "utf-8");
  return decoder.decode(buf);
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseLatest(html) {
  const text = stripTags(html);
  const m = text.match(
    /(\d{4}\/\d{2}\/\d{2})_\([^)]+\)\s*最新開獎號碼\s*(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s*特別號\s*(\d{1,2})/
  );
  if (!m) throw new Error("未匹配到最新开奖号码");
  const nextMatch = text.match(/下期開獎日:\s*(\d{4}\/\d{2}\/\d{2})/);
  return {
    drawDate: m[1].replace(/\//g, "-"),
    numbers: m.slice(2, 8).map(pad),
    special: pad(m[8]),
    nextDrawDate: nextMatch ? nextMatch[1].replace(/\//g, "-") : null,
  };
}

function parseDrawList(html) {
  const text = stripTags(html);
  const items = [];
  // 匹配 drawlist.asp 格式：2026 12/24 (四) 08,24,26,27,40,46 39
  const re =
    /(\d{4})\s+(\d{2})\/(\d{2})\s*\([^)]+\)\s*(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})\s+(\d{1,2})/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const nums = m.slice(4, 11).map((x) => parseInt(x, 10));
    if (nums.every((n) => n >= 1 && n <= 49)) {
      items.push({
        drawDate: `${m[1]}-${m[2]}-${m[3]}`,
        numbers: nums.slice(0, 6).map(pad),
        special: pad(nums[6]),
      });
    }
  }
  return items;
}

async function main() {
  const latest = parseLatest(await fetchHtml(LATEST_URL));

  let history = [];
  if (fs.existsSync(OUT_FILE)) {
    const old = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
    history = Array.isArray(old.history) ? old.history : [];
  }

  const scraped = [];
  // 抓第 1、2 页确保凑满 30 期以上
  for (const page of [1, 2]) {
    try {
      const url = page === 1 ? DRAWLIST_BASE : `${DRAWLIST_BASE}?indexpage=${page}`;
      scraped.push(...parseDrawList(await fetchHtml(url)));
    } catch (err) {
      console.warn(`第 ${page} 页跳过:`, err.message);
    }
  }

  const map = new Map();
  for (const item of [...history, ...scraped, latest]) {
    if (item?.drawDate && item?.numbers?.length === 6 && item?.special) {
      map.set(item.drawDate, { ...map.get(item.drawDate), ...item });
    }
  }

  const sorted = [...map.values()]
    .sort((a, b) => b.drawDate.localeCompare(a.drawDate))
    .slice(0, 30);

  fs.writeFileSync(
    OUT_FILE,
    JSON.stringify({ latest, history: sorted }, null, 2)
  );
  console.log("已同步最新期:", latest.drawDate, "历史共:", sorted.length, "期");
}

main();
