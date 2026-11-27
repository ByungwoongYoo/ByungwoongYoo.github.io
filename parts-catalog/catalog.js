"use strict";
const required = ["sku", "product_type_en", "spec", "price_krw"];
const priceKeys = ["sku", "price_krw"];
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
function catalogHeader(cells, requiredKeys) {
  const aliases = new Map([
    ["품번","sku"],["영문 품목","product_type_en"],["규격","spec"],["판매가(원)","price_krw"]
  ]);
  const header = (cells || []).map(cell => {
    const name = cell.trim().toLowerCase();
    return aliases.get(name) || name;
  });
  if (new Set(header).size !== header.length || requiredKeys.some(key => !header.includes(key))) {
    throw Error("첫 줄의 열 이름을 확인해 주세요. 필수 열: " + requiredKeys.join(", ") + ". 같은 뜻의 열은 한 번만 넣으세요.");
  }
  return header;
}
function values(row, header) {
  return Object.fromEntries(header.map((key,i) => [key, (row[i] ?? "").trim()]));
}
function omittedColumns(cells, header, supported) {
  return cells.flatMap((cell, index) =>
    supported.includes(header[index]) ? [] : [cell.trim() || (index + 1) + "번째 열"]);
}
function indexPrices(text) {
  const [cells, ...rows] = parseCSV(text);
  const header = catalogHeader(cells, priceKeys);
  const prices = new Map();
  for (let i=0; i<rows.length; i++) {
    const r = values(rows[i], header);
    if (!r.sku || rows[i].length !== header.length) {
      throw Error("가격표 데이터 " + (i+1) + "행의 품번과 열 개수를 확인해 주세요.");
    }
    const key = r.sku.toLowerCase();
    const entries = prices.get(key) || [];
    entries.push({row:i+1, sku:r.sku, price:r.price_krw});
    prices.set(key, entries);
  }
  return {prices, omitted: omittedColumns(cells, header, priceKeys)};
}
function indexShopExport(text) {
  const [cells, ...rows] = parseCSV(text);
  const header = (cells || []).map(cell => cell.trim().toLowerCase());
  const handleColumns = header.flatMap((name,i) => ["url handle","handle"].includes(name) ? [i] : []);
  const skuColumns = header.flatMap((name,i) => ["sku","variant sku"].includes(name) ? [i] : []);
  if (handleColumns.length !== 1 || skuColumns.length !== 1) {
    throw Error("기존 상품 CSV에 URL handle과 SKU 열이 하나씩 필요합니다. 이전 양식의 Handle과 Variant SKU도 쓸 수 있습니다.");
  }
  if (!rows.length) throw Error("기존 상품 CSV에 상품 행이 없습니다.");
  const handles = new Set(), skus = new Set();
  const titleColumn = header.indexOf("title");
  for (const [i,row] of rows.entries()) {
    const where = "기존 상품 CSV의 " + (i+1) + "번째 데이터 행에서 ";
    if (row.length !== header.length) throw Error(where + "열 개수를 확인하세요.");
    const handle = row[handleColumns[0]].trim();
    if (handle) handles.add(handle.toLowerCase());
    else if (!handles.size || (titleColumn !== -1 && row[titleColumn].trim())) {
      throw Error(where + "URL 핸들을 확인하세요.");
    }
    const sku = row[skuColumns[0]].trim();
    if (sku) skus.add(sku);
  }
  return {handles, skus};
}
function convert(text, priceText, shopText) {
  const priceTable = priceText == null ? null : indexPrices(priceText);
  const prices = priceTable?.prices;
  const shop = shopText == null ? null : indexShopExport(shopText);
  const [cells, ...rows] = parseCSV(text);
  const header = catalogHeader(cells, required.slice(0,3));
  if (!prices && !header.includes("price_krw")) throw Error("품목표에 원화 판매가 열이 없습니다. 별도 가격표 CSV를 선택하면 변환합니다.");
  const records = rows.map(row => values(row, header));
  const counts = new Map();
  for (const r of records) {
    const key = r.sku.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const withVendor = header.includes("vendor") && records.some(r => r.vendor);
  const outputHeaders = withVendor ? [...headers.slice(0,6), "Vendor", ...headers.slice(6)] : headers;
  const output = [outputHeaders], review = [["CSV data row", "SKU", "확인할 내용"]];
  records.forEach((r,i) => {
    const reasons = [], key = r.sku.toLowerCase(), ko = names.get(r.product_type_en.toLowerCase());
    if (rows[i].length !== header.length) reasons.push("열 개수 확인");
    if (!/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(r.sku)) reasons.push("SKU 형식 확인");
    if (counts.get(key)>1) reasons.push("중복 SKU 전체 보류");
    const handle = "part-" + key;
    if (shop?.skus.has(r.sku)) reasons.push("기존 상품과 SKU가 같음");
    if (shop?.handles.has(handle)) reasons.push("기존 상품과 URL 핸들이 같음");
    if (!ko) reasons.push("한글 품명 검토");
    if (!r.spec || /[\r\n\t]/.test(r.spec) || /^[=+\-@]/.test(r.spec)) reasons.push("규격 확인");
    if (r.vendor && (/[\r\n\t]/.test(r.vendor) || /^[=+\-@]/.test(r.vendor))) reasons.push("공급사명 확인");
    if (prices) {
      const entries = prices.get(key);
      if (!entries) reasons.push("가격표에 품번 없음");
      else if (entries.length !== 1) reasons.push("가격표에 같은 품번이 여러 번 있음");
      else if (entries[0].sku !== r.sku) reasons.push("가격표 품번의 대소문자가 다름");
      else {
        const price = entries[0].price;
        if (!/^[1-9]\d{0,9}$/.test(price)) reasons.push("가격표의 원화 판매가 확인");
        else if (r.price_krw && r.price_krw !== price) reasons.push("품목표와 가격표의 판매가가 다름");
        else r.price_krw = price;
      }
    }
    if (!prices && !/^[1-9]\d{0,9}$/.test(r.price_krw)) reasons.push("원화 판매가 확인");
    if (reasons.length) review.push([i+1,r.sku,reasons.join(" / ")]);
    else {
      const row = [ko+" "+r.spec,handle,r.sku,"Title","Default Title",r.price_krw];
      if (withVendor) row.push(r.vendor);
      output.push([...row, "false", "draft"]);
    }
  });
  if (prices) {
    for (const [key, entries] of prices) {
      if (counts.has(key)) continue;
      for (const entry of entries) review.push(["가격표 "+entry.row,entry.sku,"품목표에 품번 없음"]);
    }
  }
  const omitted = {
    parts: omittedColumns(cells, header, [...required, "vendor"]),
    prices: priceTable?.omitted || []
  };
  return {output,review,omitted};
}
if (typeof module !== "undefined") module.exports = {parseCSV,csv,convert,headers};
