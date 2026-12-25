import fs from "node:fs";

const HK_HOST = ["www", "pilio", "idv", "tw"].join(".");
const HK_LATEST_URL = ["https:", "", HK_HOST, "main_ltohk.asp"].join("/");
const HK_LIST_URL = ["https:", "", HK_HOST, "ltohk", "drawlist", "drawlist.asp"].join("/");
const HK_FILE = "hkjc-latest.json";

const MO_HOST = ["www", "macaumarksix", "cc"].join(".");
const MO_LIST_URL = ["https:", "", MO_HOST, "post"].join("/");
const MO_FILE = "macau-history.json";

const pad = (n) => String(n).padStart(2, "0");

async function fetchHtml(url, referer) {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      Referer: referer,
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

function parseHkLatest(html) {
  const text = stripTags(html);
  const m = text.match(
    /(\d{4}\/\d{2}\/\d{2})_\([^)]+\)\s*最新開獎號碼\s*(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s*特別號\s*(\d{1,2})/
  );
  if (!m) throw new Error("未匹配到香港最新开奖号码");
  const nextMatch = text.match(/下期開獎日:\s*(\d{4}\/\d{2}\/\d{2})/);
  return {
    drawDate: m[1].replace(/\//g, "-"),
    numbers: m.slice(2, 8).map(pad),
    special: pad(m[8]),
    nextDrawDate: nextMatch ? nextMatch[1].replace(/\//g, "-") : null,
  };
}

function parseHkDrawList(html) {
  const text = stripTags(html);
  const items = [];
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

function parseMacauPost(html) {
  const text = stripTags(html);
  const items = [];
  const blocks = text.split(/期號第\s*/).slice(1);

  for (const block of blocks) {
    const issueMatch = block.match(/^\d{4}(\d{3})\s*期/);
    const dateMatch = block.match(/開獎時間\s*(\d{4}-\d{2}-\d{2})/);
    const numsMatch = block.match(/中獎號碼([\s\S]{0,120})/);
    if (!issueMatch || !dateMatch || !numsMatch) continue;

    const rawNums = (numsMatch[1].match(/\d{2}/g) || [])
      .slice(0, 7)
      .map((x) => parseInt(x, 10));

    if (rawNums.length === 7 && rawNums.every((n) => n >= 1 && n <= 49)) {
      items.push({
        issue: issueMatch[1],
        drawDate: dateMatch[1],
        numbers: rawNums.slice(0, 6).map(pad),
        special: pad(rawNums[6]),
      });
    }
  }
  return items;
}

async function syncHk() {
  const latest = parseHkLatest(await fetchHtml(HK_LATEST_URL, HK_LATEST_URL));
  const old = fs.existsSync(HK_FILE)
    ? JSON.parse(fs.readFileSync(HK_FILE, "utf8"))
    : {};
  const scraped = [];
    for (let page = 1; page <= 2; page++) {
    try {
      const url = page === 1 ? HK_LIST_URL : `${HK_LIST_URL}?indexpage=${page}`;
      scraped.push(...parseHkDrawList(await fetchHtml(url, HK_LATEST_URL)));
    } catch (err) {
      console.warn(`香港第 ${page} 页跳过:`, err.message);
    }
  }
  const map = new Map();
  for (const item of [...(old.history || []), ...scraped, latest]) {
    if (item?.drawDate && item?.numbers?.length === 6 && item?.special) {
      map.set(item.drawDate, { ...map.get(item.drawDate), ...item });
    }
  }
  const history = [...map.values()]
    .sort((a, b) => b.drawDate.localeCompare(a.drawDate))
    .slice(0, 30);
  fs.writeFileSync(HK_FILE, JSON.stringify({ latest, history }, null, 2));
  console.log("香港同步完成:", history.length, "期");
}

async function syncMacau() {
  const old = fs.existsSync(MO_FILE)
    ? JSON.parse(fs.readFileSync(MO_FILE, "utf8"))
    : {};
  let scraped = [];
  try {
    scraped = parseMacauPost(await fetchHtml(MO_LIST_URL, MO_LIST_URL));
    console.log("澳门页面解析到:", scraped.length, "期");
  } catch (err) {
    console.warn("澳门历史页抓取跳过:", err.message);
  }
  const map = new Map();
  for (const item of [...scraped, ...(old.history || [])]) {
    if (item?.issue && item?.drawDate && item?.numbers?.length === 6 && item?.special) {
      map.set(item.issue, item);
    }
  }
  const history = [...map.values()]
    .sort((a, b) => parseInt(b.issue, 10) - parseInt(a.issue, 10))
    .slice(0, 30);
  fs.writeFileSync(MO_FILE, JSON.stringify({ history }, null, 2));
  console.log("澳门同步完成:", history.length, "期");
}

async function main() {
  await syncHk();
  await syncMacau();
}

main();
