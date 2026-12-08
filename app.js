'use strict';

const $ = (id) => document.getElementById(id);
const formatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const number = new Intl.NumberFormat('ja-JP');
const pageSize = 50;
let records = [];
let visible = [];
let page = 0;
let loadId = 0;

function normalize(data) {
  if (!data || typeof data !== 'object') throw new Error('JSONの最上位には記録のオブジェクトまたは配列が必要です。');
  const values = Object.values(data);
  const valid = [];
  for (const row of values) {
    if (!row || typeof row.Date !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(row.Date)) continue;
    const time = Date.parse(row.Date);
    const { lat, lon } = row;
    if (!Number.isFinite(time) || !Number.isFinite(lat) || !Number.isFinite(lon) ||
        Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const stamp = formatter.format(time);
    const fields = ['Prefecture', 'City', 'Area', 'Station'].map((key) =>
      typeof row[key] === 'string' ? row[key].trim() : '');
    valid.push({ time, stamp, day: stamp.slice(0, 10), hour: Number(stamp.slice(11, 13)), lat, lon,
      fields, search: fields.join(' ').normalize('NFKC').toLowerCase() });
  }
  return { valid: valid.sort((a, b) => b.time - a.time), skipped: values.length - valid.length };
}

function load(data, name) {
  const { valid, skipped } = normalize(data);
  records = valid;
  $('filters').reset();
  const prefectures = [...new Set(records.map((r) => r.fields[0]).filter(Boolean))];
  $('pref').replaceChildren(new Option('すべて', ''), ...prefectures.sort((a, b) =>
    a.localeCompare(b, 'ja')).map((pref) => new Option(pref, pref)));
  $('status').classList.remove('error');
  $('status').textContent = `${name} · ${number.format(valid.length)}件を読み込みました` +
    (skipped ? ` · 日時または座標が無効な${number.format(skipped)}件を除外` : '');
  filter();
}

function filter() {
  const from = $('from').value;
  const to = $('to').value;
  const pref = $('pref').value;
  const query = $('query').value.trim().normalize('NFKC').toLowerCase();
  $('to').setCustomValidity(from && to && from > to ? '終了日を開始日以降にしてください。' : '');
  visible = records.filter((r) => (!from || r.day >= from) && (!to || r.day <= to) &&
    (!pref || r.fields[0] === pref) && (!query || r.search.includes(query)));
  page = 0;
  render();
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function drawMap() {
  const canvas = $('map');
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  if (!visible.length) {
    ctx.fillStyle = '#526560';
    ctx.textAlign = 'center';
    ctx.fillText('表示する地点がありません', width / 2, height / 2);
    return;
  }
  let west = 180, east = -180, south = 90, north = -90;
  for (const { lat, lon } of visible) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const correction = Math.max(0.001, Math.cos((north + south) * Math.PI / 360));
  const scale = Math.min((width - 34) / Math.max((east - west) * correction, 0.00001),
    (height - 34) / Math.max(north - south, 0.00001));
  ctx.fillStyle = 'rgba(23, 104, 79, .48)';
  for (const { lat, lon } of visible) {
    const x = width / 2 + (lon - (west + east) / 2) * correction * scale;
    const y = height / 2 - (lat - (north + south) / 2) * scale;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
}

function renderTable() {
  const total = Math.ceil(visible.length / pageSize);
  $('page').textContent = total ? `${page + 1} / ${total}` : '0 / 0';
  $('prev').disabled = page === 0;
  $('next').disabled = page + 1 >= total;
  const rows = visible.slice(page * pageSize, (page + 1) * pageSize).map((r) => {
    const tr = node('tr');
    tr.append(...[r.stamp, ...r.fields, `${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`]
      .map((value) => node('td', value || '—')));
    return tr;
  });
  if (!rows.length) {
    const tr = node('tr');
    const td = node('td', '該当する記録がありません');
    td.colSpan = 6;
    tr.append(td);
    rows.push(tr);
  }
  $('rows').replaceChildren(...rows);
}

function render() {
  const stations = new Map();
  const hours = Array(24).fill(0);
  const days = new Set();
  const prefectures = new Set();
  for (const r of visible) {
    const [pref, city, , station] = r.fields;
    if (station) {
      const key = JSON.stringify([pref, city, station]);
      if (!stations.has(key)) stations.set(key, { label: [station, city || pref].filter(Boolean).join(' · '), count: 0 });
      stations.get(key).count++;
    }
    if (pref) prefectures.add(pref);
    days.add(r.day);
    hours[r.hour]++;
  }
  const metrics = { count: visible.length, days: days.size, areas: prefectures.size, stations: stations.size };
  for (const [id, value] of Object.entries(metrics)) $(id).textContent = number.format(value);
  const ranks = [...stations.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ja')).slice(0, 8);
  $('ranking').replaceChildren(...ranks.map(({ label, count }) => {
    const li = node('li');
    const line = node('div', undefined, 'rank');
    line.append(node('span', label), node('span', number.format(count)));
    const track = node('span', undefined, 'track');
    const bar = node('span');
    bar.style.width = `${count / ranks[0].count * 100}%`;
    track.append(bar);
    li.append(line, track);
    return li;
  }));
  if (!ranks.length) $('ranking').append(node('li', '駅名のある記録がありません'));
  const peak = Math.max(1, ...hours);
  $('hours').replaceChildren(...hours.map((count, hour) => {
    const column = node('div', undefined, 'hour');
    const bar = node('span', undefined, 'bar');
    bar.style.height = `${count / peak * 100}%`;
    column.title = `${hour}時台 · ${number.format(count)}件`;
    column.setAttribute('aria-label', column.title);
    column.append(bar, node('span', String(hour)));
    return column;
  }));
  drawMap();
  renderTable();
}

$('file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const id = ++loadId;
  try {
    const source = await file.text();
    if (id === loadId) load(JSON.parse(source.replace(/^\uFEFF/, '')), file.name);
  } catch (error) {
    if (id !== loadId) return;
    $('status').classList.add('error');
    $('status').textContent = `読み込みに失敗しました。JSONの形式を確認してください。既存の集計は引き続き表示されます。`;
  }
});

$('sample').addEventListener('click', () => {
  loadId++;
  const places = [
    ['神奈川県', '相模原市', '橋本', '橋本駅', 35.595, 139.345],
    ['東京都', '八王子市', '旭町', '八王子駅', 35.656, 139.338],
    ['東京都', '新宿区', '新宿', '新宿駅', 35.69, 139.70],
    ['神奈川県', '横浜市', '高島', '横浜駅', 35.466, 139.623],
  ];
  const sample = Array.from({ length: 120 }, (_, i) => {
    const [Prefecture, City, Area, Station, lat, lon] = places[(i + Math.floor(i / 9)) % places.length];
    return { Prefecture, City, Area, Station, lat: lat + Math.sin(i) * 0.009,
      lon: lon + Math.cos(i) * 0.009, Date: new Date(Date.UTC(2026, 10, 1, 22) + i * 39800000).toISOString() };
  });
  load(sample, '架空のサンプル');
});
$('filters').addEventListener('input', filter);
$('filters').addEventListener('reset', () => requestAnimationFrame(filter));
$('filters').addEventListener('submit', (event) => event.preventDefault());
$('prev').addEventListener('click', () => { page--; renderTable(); });
$('next').addEventListener('click', () => { page++; renderTable(); });
new ResizeObserver(drawMap).observe($('map'));
render();
