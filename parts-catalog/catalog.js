"use strict";
const required = ["sku", "product_type_en", "spec", "price_krw"];
const names = new Map([
  ["mounting bracket", "고정 브래킷"], ["cable sleeve", "케이블 슬리브"],
  ["desk grommet", "책상 전선 통과구(그로밋)"], ["storage bin", "부품 보관함"], ["cable clip", "케이블 클립"]
]);
const headers = ["Title","URL handle","SKU","Option1 name","Option1 value","Price","Published on online store","Status"];

function parseCSV(text) {
  text = text.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], field = "", quoted = false, afterQuote = false;
  function column() { row.push(field); field = ""; afterQuote = false; }
  function line() { column(); if (row.some(x => x !== "")) rows.push(row); row = []; }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i+1] === '"') { field += '"'; i++; }
      else { quoted = false; afterQuote = true; }
    } else if (ch === ",") column();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i+1] === "\n") i++;
      line();
    } else if (ch === '"' && field === "" && !afterQuote) quoted = true;
    else if (afterQuote || ch === '"') throw Error("따옴표 위치를 확인해 주세요.");
    else field += ch;
  }
  if (quoted) throw Error("닫히지 않은 따옴표가 있습니다.");
  line();
  return rows;
}
function csv(rows) {
  return "\uFEFF" + rows.map(row => row.map(value => {
    let s = String(value);
    if (/^\s*[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }).join(",")).join("\r\n") + "\r\n";
}
function convert(text) {
  const [header, ...rows] = parseCSV(text);
  if (!header || new Set(header).size !== header.length || required.some(h => !header.includes(h)))
    throw Error("첫 줄에 sku, product_type_en, spec, price_krw를 각각 한 번씩 넣어 주세요.");
  const records = rows.map(row => Object.fromEntries(header.map((k,i) => [k, (row[i] ?? "").trim()])));
  const counts = new Map();
  for (const r of records) {
    const key = r.sku.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const output = [headers], review = [["CSV data row", "SKU", "확인할 내용"]];
  records.forEach((r,i) => {
    const reasons = [], key = r.sku.toLowerCase(), ko = names.get(r.product_type_en.toLowerCase());
    if (rows[i].length !== header.length) reasons.push("열 개수 확인");
    if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(r.sku)) reasons.push("SKU 형식 확인");
    if (counts.get(key)>1) reasons.push("중복 SKU 전체 보류");
    if (!ko) reasons.push("한글 품명 검토");
    if (!r.spec || /[\r\n\t]/.test(r.spec) || /^[=+\-@]/.test(r.spec)) reasons.push("규격 확인");
    if (!/^[1-9]\d{0,9}$/.test(r.price_krw)) reasons.push("원화 판매가 확인");
    if (reasons.length) review.push([i+1,r.sku,reasons.join(" / ")]);
    else output.push([ko+" "+r.spec,"part-"+key,r.sku,"Title","Default Title",r.price_krw,"false","draft"]);
  });
  return {output,review};
}
if (typeof module !== "undefined") module.exports = {parseCSV,csv,convert,headers};
