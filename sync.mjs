import fs from "node:fs";

const HOST = ["www", "pilio", "idv", "tw"].join(".");
const LATEST_URL = ["https:", "", HOST, "main_ltohk.asp"].join("/");
const LIST_URL = ["https:", "", HOST, "ltohk", "listhkAPP.asp"].join("/");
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

function parseHistoryList(html) {
  const text = stripTags(html);
  const items = [];
  // 匹配历史列表里的每一期：YYYY/MM/DD 后紧跟 6 个正码与 1 个特别号
  const re =
    /(\d{4}\/\d{2}\/\d{2})(?:_\([^)]+\))?\D{0,12}(\d{1,2})[\s,、]+(\d{1,2})[\s,、]+(\d{1,2})[\s,、]+(\d{1,2})[\s,、]+(\d{1,2})[\s,、]+(\d{1,2})\D{0,12}(\d{1,2})/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const nums = m.slice(2, 9).map((x) => parseInt(x, 10));
    if (nums.every((n) => n >= 1 && n <= 49)) {
      items.push({
        drawDate: m[1].replace(/\//g, "-"),
        numbers: nums.slice(0, 6).map(pad),
        special: pad(nums[6]),
      });
    }
  }
  return items;
}

async function main() {
  const latestHtml = await fetchHtml(LATEST_URL);
  const latest = parseLatest(latestHtml);

  let history = [];
  if (fs.existsSync(OUT_FILE)) {
    const old = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
    history = Array.isArray(old.history) ? old.history : [];
  }

  let scraped = [];
  try {
    const listHtml = await fetchHtml(LIST_URL);
    scraped = parseHistoryList(listHtml);
  } catch (err) {
    console.warn("历史列表抓取跳过:", err.message);
  }

  const map = new Map();
  for (const item of [...history, ...scraped, latest]) {
    if (item?.drawDate && item?.numbers?.length === 6 && item?.special) {
      map.set(item.drawDate, {
        ...map.get(item.drawDate),
        ...item,
      });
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
