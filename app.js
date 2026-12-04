const get = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('zh-CN');

async function inspectPage() {
  const button = get('probe').querySelector('button');
  button.disabled = true;
  get('page').hidden = true;
  get('status').textContent = '正在请求公开页面…';
  try {
    const url = new URL(get('url').value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('请输入 HTTP 或 HTTPS 地址。');
    const start = performance.now();
    const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('网站返回 HTTP ' + response.status);
    const html = await response.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const details = [
      ['响应状态', response.status],
      ['页面标题', doc.title || '未设置'],
      ['HTML 大小', (new Blob([html]).size / 1024).toFixed(1) + ' KiB'],
      ['本次请求耗时', Math.round(performance.now() - start) + ' ms'],
      ['HTML 中的脚本', doc.scripts.length],
    ];
    get('page').replaceChildren(...details.map(([name, value]) => {
      const item = document.createElement('div');
      appendText(item, 'dt', name);
      appendText(item, 'dd', value);
      return item;
    }));
    get('page').hidden = false;
    get('status').textContent = '已读取初始 HTML。请求耗时包含下载时间，页面渲染由目标网站自行完成。';
  } catch (error) {
    get('status').textContent = error instanceof TypeError ? '请求失败。目标站点可能限制跨域读取，或当前网络无法连接。' : error.message;
  } finally {
    button.disabled = false;
  }
}

get('probe').addEventListener('submit', (event) => {
  event.preventDefault();
  inspectPage();
});
inspectPage();

function appendText(parent, tag, value) {
  const item = document.createElement(tag);
  item.textContent = value;
  parent.append(item);
  return item;
}

function parseDailyCsv(text) {
  const lines = text.replace(/^\uFEFF/, '').trim().split(/\r\n|\n|\r/);
  const split = (line) => line.split(',').map((value) => value.trim().replace(/^"([^"]*)"$/, '$1'));
  const headers = split(lines.shift());
  const columns = [['日期', 'date'], ['访问次数', 'visits'], ['报名点击', 'clicks'], ['报名提交', 'registrations']]
    .map((aliases) => headers.findIndex((header) => aliases.includes(header.toLowerCase())));
  if (columns.includes(-1)) throw new Error('CSV 需要日期、访问次数、报名点击和报名提交四列。');
  const seen = new Set();
  const parsed = [];
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    const cells = split(line);
    const [date, ...counts] = columns.map((column) => cells[column]);
    const time = Date.parse(date + 'T00:00:00Z');
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
    if (!validDate || counts.some((value) => !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) {
      throw new Error('第 ' + (index + 2) + ' 行需要有效日期和非负整数。');
    }
    if (seen.has(date)) throw new Error('日期重复：' + date + '。请先按日汇总。');
    seen.add(date);
    parsed.push([date, ...counts.map(Number)]);
  });
  if (!parsed.length) throw new Error('CSV 中还没有统计记录。');
  return parsed.sort((a, b) => a[0].localeCompare(b[0]));
}

const initialTrafficStatus = get('traffic-status').innerHTML;
let daily = [];
let visible = [];
let upload = 0;
get('file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const ticket = ++upload;
  try {
    const parsed = parseDailyCsv(await file.text());
    if (ticket !== upload) return;
    daily = parsed;
    get('from').value = daily[0][0];
    get('to').value = daily.at(-1)[0];
    get('report').hidden = false;
    get('empty-metrics').hidden = true;
    get('traffic-status').textContent = '当前数据来自本次导入的 CSV，仅在此页面使用。';
    get('data-status').textContent = '已导入 ' + daily.length + ' 天记录。';
    get('view-report').hidden = false;
    render();
  } catch (error) {
    if (ticket !== upload) return;
    daily = [];
    visible = [];
    get('report').hidden = true;
    get('empty-metrics').hidden = false;
    get('traffic-status').innerHTML = initialTrafficStatus;
    get('view-report').hidden = true;
    get('data-status').textContent = error.message;
  }
});

function render() {
  const from = get('from').value;
  const to = get('to').value;
  visible = daily.filter(([date]) => (!from || date >= from) && (!to || date <= to));
  get('range-status').textContent = from && to && from > to ? '结束日期应晚于或等于开始日期。' : '当前范围有 ' + visible.length + ' 天记录。';
  const [visits, clicks, registrations] = visible.reduce(([a,b,c], [,x,y,z]) => [a+x,b+y,c+z], [0,0,0]);
  const ratio = (a, b) => visible.length && b ? (100 * a / b).toFixed(1) + '%' : '—';
  const counts = [visits, clicks, registrations].map((value) => visible.length ? number.format(value) : '—');
  get('metrics').replaceChildren(...[
    ['访问次数', counts[0]], ['报名点击', counts[1]], ['报名提交', counts[2]],
    ['访问到点击', ratio(clicks, visits)], ['点击到提交', ratio(registrations, clicks)],
  ].map(([label, value]) => {
    const card = document.createElement('div');
    appendText(card, 'span', label);
    appendText(card, 'strong', value);
    return card;
  }));
  get('rows').replaceChildren(...visible.map(([date, ...values]) => {
    const row = document.createElement('tr');
    appendText(row, 'td', date);
    values.forEach((value) => appendText(row, 'td', number.format(value)));
    return row;
  }));
  draw();
}

function draw() {
  if (get('report').hidden) return;
  const canvas = get('chart');
  const width = canvas.clientWidth;
  if (!width) return;
  const height = canvas.clientHeight;
  const scale = window.devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.font = '13px system-ui';
  ctx.fillStyle = '#54675d';
  if (!visible.length) {
    ctx.fillText('当前日期范围没有数据', 8, 30);
    return;
  }
  const column = Number(get('series').value);
  const values = visible.map((row) => row[column]);
  const max = values.reduce((a, b) => Math.max(a, b), 1);
  const left = Math.ceil(ctx.measureText(number.format(max)).width) + 12;
  const right = width - 12;
  const bottom = height - 35;
  const top = 16;
  for (let index = 0; index <= 4; index++) {
    const y = top + (bottom - top) * index / 4;
    ctx.strokeStyle = '#dbe5dd';
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillText(number.format(Math.round(max * (1 - index / 4))), 0, y + 4);
  }
  const dateValue = (date) => Date.parse(date + 'T00:00:00Z');
  const first = dateValue(visible[0][0]);
  const last = dateValue(visible.at(-1)[0]);
  const x = (date) => first === last ? (left + right) / 2 : left + (right - left) * (dateValue(date) - first) / (last - first);
  const y = (value) => bottom - (bottom - top) * value / max;
  ctx.strokeStyle = '#115941';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  visible.forEach(([date], index) => {
    const gap = index && dateValue(date) - dateValue(visible[index - 1][0]) > 86400000;
    if (!index || gap) ctx.moveTo(x(date), y(values[index]));
    else ctx.lineTo(x(date), y(values[index]));
  });
  ctx.stroke();
  ctx.fillStyle = '#115941';
  visible.forEach(([date], index) => {
    ctx.beginPath();
    ctx.arc(x(date), y(values[index]), 2.8, 0, 2 * Math.PI);
    ctx.fill();
  });
  ctx.fillStyle = '#54675d';
  const firstLabel = visible[0][0];
  const lastLabel = visible.at(-1)[0];
  ctx.fillText(firstLabel, left, height - 10);
  if (first !== last) ctx.fillText(lastLabel, Math.max(left, right - ctx.measureText(lastLabel).width), height - 10);
}

for (const id of ['from', 'to']) get(id).addEventListener('change', render);
get('series').addEventListener('change', draw);
window.addEventListener('resize', draw);

const officialUrl = 'https://moonbitlang.github.io/Hackathon2026/';
const mediums = {
  wechat_group: 'community',
  wechat_official: 'social',
  feishu: 'community',
  xiaohongshu: 'social',
  custom: 'referral',
};

function trackingUrl(channel, customSource, campaign) {
  const url = new URL(officialUrl);
  url.searchParams.set('utm_source', channel === 'custom' ? customSource : channel);
  url.searchParams.set('utm_medium', mediums[channel]);
  url.searchParams.set('utm_campaign', campaign);
  return url.href;
}

get('source').addEventListener('change', () => {
  const custom = get('source').value === 'custom';
  get('custom-source-field').hidden = !custom;
  get('custom-source').disabled = !custom;
  get('custom-source').required = custom;
});

get('tracking').addEventListener('input', (event) => {
  event.target.setCustomValidity('');
  get('link-result').hidden = true;
});

get('tracking').addEventListener('submit', (event) => {
  event.preventDefault();
  const channel = get('source').value;
  const fields = channel === 'custom' ? ['custom-source', 'campaign'] : ['campaign'];
  for (const id of fields) {
    const input = get(id);
    if (!input.value.trim()) {
      input.setCustomValidity('请输入有效内容。');
      input.reportValidity();
      return;
    }
  }
  get('tracking-url').value = trackingUrl(channel, get('custom-source').value.trim(), get('campaign').value.trim());
  get('copy-status').textContent = '';
  get('link-result').hidden = false;
});

get('copy').addEventListener('click', async () => {
  const field = get('tracking-url');
  try {
    await navigator.clipboard.writeText(field.value);
    get('copy-status').textContent = '已复制，可直接转发。';
  } catch {
    field.select();
    get('copy-status').textContent = '链接已选中，请按系统快捷键复制。';
  }
});
