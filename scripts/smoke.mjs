// 标卡冒烟测试：需要 DSH 带 --remote-debugging-port=9222 运行
// 用法: node scripts\smoke.mjs
const base = 'http://127.0.0.1:9222';
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

const targets = await (await fetch(base + '/json')).json();
const page = targets.find(t => t.type === 'page');
if (!page) { console.error('没有页面目标，DSH 没在运行？'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let mid = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++mid; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const evaluate = async expression => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails));
  return r.result.value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

try {
  // 1. 样式注入且带版本指纹
  const style = await evaluate(`(() => { const s = document.getElementById('dsh-biaoka-style'); return s ? { v: s.dataset.v || '', drawer: s.textContent.includes('bk-as-drawer') } : null })()`);
  ok('样式注入+版本指纹', !!style && !!style.v && style.drawer, JSON.stringify(style));

  // 2. 会话内详情 = 右侧全高抽屉
  const chat = await evaluate(`(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const btn = document.querySelector('.bk-iconbtn.marked');
    if (!btn) return { skip: true };
    btn.click(); await sleep(500);
    const d = document.querySelector('.bk-drawer');
    if (!d) return { opened: false };
    const r = d.getBoundingClientRect();
    const out = { opened: true, flushRight: Math.abs(r.x + r.width - innerWidth) < 2, fullHeight: Math.abs(r.height - innerHeight) < 2, w: Math.round(r.width), h: Math.round(r.height) };
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(300);
    out.escClosed = !document.querySelector('.bk-drawer');
    return out;
  })()`);
  if (chat.skip) console.log('SKIP  会话内抽屉（当前会话没有已标消息）');
  else ok('会话内抽屉贴右全高+Esc', chat.opened && chat.flushRight && chat.fullHeight && chat.escClosed, JSON.stringify(chat));

  // 3. 面板详情 = 容器内右侧抽屉
  const panel = await evaluate(`(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const nav = document.querySelector('nav[aria-label="全局面板"] button[aria-label="标卡"]');
    if (nav) { nav.click(); await sleep(700); }
    const p = document.querySelector('.bk-panel');
    if (!p) return { skip: true };
    const pw = Math.round(p.getBoundingClientRect().width);
    const row = p.querySelector('.bk-row .bk-rowopen') || p.querySelector('.bk-row');
    if (!row) return { skip: true, pw };
    row.click(); await sleep(450);
    const c = document.querySelector('.bk-cover');
    if (!c) return { opened: false, pw };
    const r = c.getBoundingClientRect();
    const out = { opened: true, pw, w: Math.round(r.width), bar: !!c.querySelector('.bk-cover-bar'), wide: pw >= 760 ? Math.abs(r.width - 621) < 3 : r.width < pw };
    c.querySelector('.bk-close')?.click(); await sleep(250);
    out.closed = !document.querySelector('.bk-cover');
    return out;
  })()`);
  if (panel.skip) console.log('SKIP  面板抽屉（没有面板或没有卡片行）');
  else ok('面板抽屉+顶栏+关闭', panel.opened && panel.bar && panel.wide && panel.closed, JSON.stringify(panel));

  const failed = results.filter(r => !r.pass).length;
  console.log(failed === 0 ? '全部通过' : `${failed} 项失败`);
  process.exitCode = failed === 0 ? 0 : 1;
} finally { ws.close(); }