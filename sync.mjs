import fs from "node:fs";

const SOURCE_URL = "https://www.pilio.idv.tw/main_ltohk.asp";
const OUT_FILE = "hkjc-latest.json";

function parsePilioHtml(html) {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const drawMatch = text.match(
    /(\d{4}\/\d{2}\/\d{2})_\([^)]+\)\s*最新開獎號碼\s*(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s*特別號\s*(\d{1,2})/
  );
  if (!drawMatch) {
    throw new Error("未匹配到完整开奖号码");
  }

  const nextMatch = text.match(/下期開獎日:\s*(\d{4}\/\d{2}\/\d{2})/);
  const pad = (n) => String(n).padStart(2, "0");

  return {
    drawDate: drawMatch[1].replace(/\//g, "-"),
    numbers: drawMatch.slice(2, 8).map(pad),
    special: pad(drawMatch[8]),
    nextDrawDate: nextMatch ? nextMatch[1].replace(/\//g, "-") : null,
  };
}

async function main() {
  const res = await fetch(SOURCE_URL, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      Referer: "https://www.pilio.idv.tw/main_ltohk.asp",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const buf = await res.arrayBuffer();
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  const decoder = new TextDecoder(ct.includes("big5") ? "big5" : "utf-8");
  const html = decoder.decode(buf);

  const latest = parsePilioHtml(html);

  let history = [];
  if (fs.existsSync(OUT_FILE)) {
    const old = JSON.parse(fs.readFileSync(OUT_FILE, "utf8"));
    history = Array.isArray(old.history) ? old.history : [];
  }

  const map = new Map(history.map((item) => [item.drawDate, item]));
  map.set(latest.drawDate, latest);
  const sorted = [...map.values()]
    .sort((a, b) => b.drawDate.localeCompare(a.drawDate))
    .slice(0, 30);

  fs.writeFileSync(
    OUT_FILE,
    JSON.stringify({ latest, history: sorted }, null, 2)
  );
}

main();
