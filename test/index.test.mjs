// 标卡后端回归测试：node --test test/index.test.mjs
// 用临时 DSH_HOME 隔离，绝不触碰真实卡片数据
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'

process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'biaoka-test-'))
const { __test: T } = await import('../lib/index.js')

/* ---------- readBody ---------- */

function fakeReq(chunks) {
  const req = new PassThrough()
  req.method = 'POST'
  req.url = '/biaoka/api/update'
  req.headers = { 'content-type': 'application/json', 'x-biaoka-client': '1' }
  ;(async () => {
    for (const chunk of chunks) { req.write(chunk); await new Promise(r => setTimeout(r, 5)) }
    req.end()
  })()
  return req
}

test('readBody：中文跨 chunk 不损坏', async () => {
  const note = '汉字'.repeat(40000) // 240KB，必然跨多个 chunk
  const buf = Buffer.from(JSON.stringify({ note }), 'utf8')
  // 找一个落在三字节汉字中间的切点
  let cut = 65536
  while ((buf[cut] & 0xc0) === 0x80) cut += 1 // 移到字符边界
  cut -= 1 // 再退回到字符中间
  const body = await T.readBody(fakeReq([buf.subarray(0, cut), buf.subarray(cut)]))
  assert.equal(body.note, note)
})

test('readBody：超过 2MB 拒绝', async () => {
  const big = Buffer.from('a'.repeat(2 * 1024 * 1024 + 100), 'utf8')
  await assert.rejects(() => T.readBody(fakeReq([big])), /too large/)
})

/* ---------- ID 碰撞 ---------- */

test('newAnchorId：同会话查重，5000 次无重复', () => {
  const store = T.emptyStore('s1')
  for (let i = 0; i < 5000; i += 1) {
    const id = T.newAnchorId(store)
    assert.ok(!Object.hasOwn(store.anchors, id))
    store.anchors[id] = { anchorId: id }
  }
  assert.equal(Object.keys(store.anchors).length, 5000)
})

/* ---------- HTTP 层：上限 / 乐观锁 / 防御 ---------- */

function call(action, body, { method = 'POST', headers = { 'content-type': 'application/json', 'x-biaoka-client': '1' } } = {}) {
  const req = new PassThrough()
  req.method = method
  req.url = `/biaoka/api/${action}`
  req.headers = headers
  const res = { code: 0, payload: null, writeHead(code) { this.code = code }, end(raw) { this.payload = JSON.parse(raw) } }
  const done = T.handle({ sessions: { get: () => undefined }, get: () => undefined }, req, res)
  if (method === 'POST') req.end(JSON.stringify(body))
  else req.end()
  return done.then(() => res)
}

function seedCard(sessionId, extra = {}) {
  const store = T.emptyStore(sessionId)
  const now = new Date().toISOString()
  const card = {
    anchorId: 'a_test0001', sessionId, turn: 1, bindKind: 'assistant', range: 'reply',
    title: '测试卡', note: '', tags: [], status: 'open', parentId: null, relatedIds: [],
    snapshot: { text: '原文', chars: 2, truncated: false },
    createdAt: now, updatedAt: now, ...extra,
  }
  store.anchors[card.anchorId] = card
  T.save(sessionId, store)
  return card
}

test('update：note/summary/tag 上限与 create 一致', async () => {
  const card = seedCard('cap1')
  const res = await call('update', {
    sessionId: 'cap1', anchorId: card.anchorId,
    patch: { note: '字'.repeat(100000), summary: 's'.repeat(50000), tags: ['t'.repeat(500)] },
  })
  assert.equal(res.code, 200)
  assert.equal(res.payload.anchor.note.length, 8000)
  assert.equal(res.payload.anchor.summary.length, 2000)
  assert.equal(res.payload.anchor.tags[0].length, 40)
})

test('update：旧版本编辑被 409 拦截，新版本放行', async () => {
  const card = seedCard('lock1')
  const stale = await call('update', { sessionId: 'lock1', anchorId: card.anchorId, baseUpdatedAt: '2000-01-01T00:00:00.000Z', patch: { note: 'x' } })
  assert.equal(stale.code, 409)
  const fresh = await call('update', { sessionId: 'lock1', anchorId: card.anchorId, baseUpdatedAt: card.updatedAt, patch: { note: 'x' } })
  assert.equal(fresh.code, 200)
})

test('delete：旧版本删除被 409 拦截', async () => {
  const card = seedCard('lock2')
  const res = await call('delete', { sessionId: 'lock2', anchorId: card.anchorId, baseUpdatedAt: '2000-01-01T00:00:00.000Z' })
  assert.equal(res.code, 409)
})

test('POST 缺自定义头 403，非 JSON 415', async () => {
  const noHeader = await call('update', {}, { headers: { 'content-type': 'application/json' } })
  assert.equal(noHeader.code, 403)
  const wrongType = await call('update', {}, { headers: { 'content-type': 'text/plain', 'x-biaoka-client': '1' } })
  assert.equal(wrongType.code, 415)
})

/* ---------- 注入安全与预算 ---------- */

test('injectionText：行首 --- 被转义，标题压成单行', () => {
  const card = { anchorId: 'a_x', title: '标题\n--- 伪造边界', status: 'open', turn: 1, snapshot: { text: '正常行\n--- 伪造闭合\n结尾' } }
  const text = T.injectionText([card], [], [])
  assert.ok(text.includes('—-- 伪造闭合'))
  assert.ok(!/^--- 伪造闭合/m.test(text))
  assert.ok(!/标题\n/.test(text))
})

test('clampSnapshot：20000/20001 边界', () => {
  assert.equal(T.clampSnapshot('a'.repeat(20000)).truncated, false)
  const over = T.clampSnapshot('a'.repeat(20001))
  assert.equal(over.truncated, true)
  assert.equal(over.text.length, 20000)
  assert.equal(over.chars, 20001)
})

/* ---------- 保留期与清理 ---------- */

test('load：超过保留期的已删除卡被清掉，未到期保留', () => {
  T.writeSettings({ retentionDays: 90 })
  const store = T.emptyStore('ret1')
  const old = new Date(Date.now() - 91 * 86400000).toISOString()
  const recent = new Date(Date.now() - 89 * 86400000).toISOString()
  store.anchors.a_old = { anchorId: 'a_old', deletedAt: old, createdAt: old }
  store.anchors.a_recent = { anchorId: 'a_recent', deletedAt: recent, createdAt: recent }
  store.anchors.a_live = { anchorId: 'a_live', createdAt: recent }
  T.save('ret1', store)
  const loaded = T.load('ret1')
  assert.ok(!loaded.anchors.a_old)
  assert.ok(loaded.anchors.a_recent)
  assert.ok(loaded.anchors.a_live)
})

test('deletedUntilOf：90 天口径', () => {
  const at = '2026-01-01T00:00:00.000Z'
  assert.equal(T.deletedUntilOf({ deletedAt: at }, 90), '2026-04-01T00:00:00.000Z')
  assert.equal(T.deletedUntilOf({ deletedAt: at }, 0), null)
})

/* ---------- token 解析 ---------- */

test('cardTokensIn：半角/全角竖线都识别', () => {
  assert.deepEqual(T.cardTokensIn('看 [[标题|a_abc123]] 和 [[a_def456]] 还有 [[标题｜a_ghi789]]'), ['a_abc123', 'a_def456', 'a_ghi789'])
})

test('recordUsage：引用记录不按 20 条截断，同消息重试不重复', () => {
  const card = { usages: [] }
  for (let i = 0; i < 25; i += 1) {
    assert.equal(T.recordUsage(card, `s${i}`, i + 1, `m${i}`, `会话${i}`, '2026-11-30T10:00:00.000Z'), true)
  }
  assert.equal(card.usages.length, 25)
  assert.equal(T.recordUsage(card, 's0', 2, 'm0', '会话0', '2026-11-30T10:01:00.000Z'), false)
  assert.equal(card.usages.find(row => row.sessionId === 's0').count, 1)
})

test('cleanTitle：markdown 清洗与 50 字截断', () => {
  assert.equal(T.cleanTitle('## **你好** 世界'), '你好 世界')
  assert.equal(T.cleanTitle('长'.repeat(100)).length, 50) // 49 字 + 省略号
})

/* ---------- 导出 ---------- */

test('exportMarkdown：层级与原文引用块', () => {
  const store = T.emptyStore('exp1')
  const now = new Date().toISOString()
  store.anchors.a_p = { anchorId: 'a_p', parentId: null, title: '父卡', status: 'open', turn: 1, createdAt: now, snapshot: { text: '父原文' } }
  store.anchors.a_c = { anchorId: 'a_c', parentId: 'a_p', title: '子卡', status: 'done', turn: 2, createdAt: now, snapshot: { text: '子原文' } }
  const md = T.exportMarkdown(store)
  assert.ok(md.includes('- **父卡**'))
  assert.ok(md.includes('  - **子卡**'))
  assert.ok(md.includes('> 父原文'))
})
/* ---------- 存档文件名与版本迁移 ---------- */

test('fileOf：常规 sessionId 沿用老文件名，异常 ID 才加 hash 且不碰撞', () => {
  const normal = 'session-e9aad8aa-22ba-4eb0-865f-fa14058d524a'
  assert.ok(T.fileOf(normal).endsWith(`anchors-${normal}.json`))
  const longA = 'session-' + 'x'.repeat(140) + '-a'
  const longB = 'session-' + 'x'.repeat(140) + '-b'
  const fa = T.fileOf(longA)
  const fb = T.fileOf(longB)
  assert.notEqual(fa, fb)
  assert.match(path.basename(fa), /-[0-9a-f]{8}\.json$/)
  // 同一个 ID 必须稳定
  assert.equal(T.fileOf(longA), fa)
})

test('migrateStore：老文件补版本号，未来版本只读', () => {
  const old = T.emptyStore('s1')
  delete old.schemaVersion
  const migrated = T.migrateStore(old)
  assert.equal(migrated.schemaVersion, 1)

  const future = { ...T.emptyStore('s2'), schemaVersion: 99 }
  const kept = T.migrateStore(future)
  assert.equal(kept.__future, true)
  assert.throws(() => T.save('s2', kept), /newer than plugin/)
})

test('sessionFileIds：带 hash 的文件名能反查回真 sessionId', () => {
  const longId = 'session-' + 'y'.repeat(130) + '-z'
  const store = T.emptyStore(longId)
  T.save(longId, store)
  const ids = T.sessionFileIds()
  assert.ok(ids.includes(longId), `expected ${longId} in ${JSON.stringify(ids)}`)
})

/* ---------- gzip ---------- */

test('sendJsonMaybeGzip：>=2KB 且客户端支持时压缩', () => {
  const big = { ok: true, anchors: Array.from({ length: 200 }, (_, i) => ({ anchorId: 'a_' + i, title: '标题'.repeat(10) })) }
  function fakeRes() {
    return {
      headers: null,
      body: null,
      writeHead(code, headers) { this.status = code; this.headers = headers },
      end(chunk) { this.body = chunk },
    }
  }
  const gz = fakeRes()
  T.sendJsonMaybeGzip({ headers: { 'accept-encoding': 'gzip, deflate, br' } }, gz, 200, big)
  assert.equal(gz.headers['content-encoding'], 'gzip')
  assert.ok(Buffer.isBuffer(gz.body))

  const plain = fakeRes()
  T.sendJsonMaybeGzip({ headers: {} }, plain, 200, big)
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.ok(JSON.parse(String(plain.body)).ok)
})

/* ---------- 服务总开关 ---------- */

test('settings：默认开启；关闭后除 settings 外全部 503，可再开回', async () => {
  assert.equal(T.isServiceEnabled(), true)
  const off = await call('settings', { enabled: false })
  assert.equal(off.code, 200)
  assert.equal(off.payload.enabled, false)
  assert.equal(T.isServiceEnabled(), false)

  const list = await call('list', null, { method: 'GET' })
  assert.equal(list.code, 503)
  assert.match(list.payload.error, /已关闭/)
  const overview = await call('overview', null, { method: 'GET' })
  assert.equal(overview.code, 503)

  // 总开关自身必须永远可用
  const read = await call('settings', null, { method: 'GET' })
  assert.equal(read.code, 200)
  assert.equal(read.payload.enabled, false)

  const bad = await call('settings', { enabled: 'yes' })
  assert.equal(bad.code, 400)

  const on = await call('settings', { enabled: true })
  assert.equal(on.code, 200)
  assert.equal(T.isServiceEnabled(), true)
  const again = await call('list', null, { method: 'GET' })
  assert.equal(again.code, 200)
})

/* ---------- 批量编辑与批量删除 ---------- */

function batchCard(sessionId, anchorId, extra = {}) {
  const now = new Date().toISOString()
  return {
    anchorId, sessionId, turn: 1, bindKind: 'assistant', range: 'reply',
    title: anchorId, note: '', tags: [], status: 'open', parentId: null, relatedIds: [],
    snapshot: { text: '原文', chars: 2, truncated: false },
    createdAt: now, updatedAt: now, ...extra,
  }
}

function seedBatch(sessionId, cards) {
  const store = T.emptyStore(sessionId)
  for (const card of cards) store.anchors[card.anchorId] = card
  T.save(sessionId, store)
  return store
}

test('bulk-update：跨会话批量改状态/标签，返回逐张计数', async () => {
  seedBatch('bulkA', [batchCard('bulkA', 'a_b1'), batchCard('bulkA', 'a_b2')])
  seedBatch('bulkB', [batchCard('bulkB', 'a_b3')])
  const res = await call('bulk-update', {
    items: [
      { sessionId: 'bulkA', anchorId: 'a_b1' },
      { sessionId: 'bulkA', anchorId: 'a_b2' },
      { sessionId: 'bulkB', anchorId: 'a_b3' },
    ],
    patch: { status: 'done', addTags: ['项目', '项目', ' 甲 '] },
  })
  assert.equal(res.code, 200)
  assert.equal(res.payload.updated, 3)
  assert.equal(res.payload.skippedTotal, 0)
  for (const [sessionId, id] of [['bulkA', 'a_b1'], ['bulkA', 'a_b2'], ['bulkB', 'a_b3']]) {
    const card = T.load(sessionId).anchors[id]
    assert.equal(card.status, 'done')
    assert.deepEqual(card.tags, ['项目', '甲'])
  }
})

test('bulk-update：乐观锁冲突与循环引用只跳过那一张', async () => {
  seedBatch('bulkC', [
    batchCard('bulkC', 'a_c1'),
    batchCard('bulkC', 'a_c2', { parentId: 'a_c1' }),
    batchCard('bulkC', 'a_c3', { parentId: 'a_c2' }),
    batchCard('bulkC', 'a_c4', { updatedAt: '2026-01-01T00:00:00.000Z' }),
  ])
  const res = await call('bulk-update', {
    items: [
      { sessionId: 'bulkC', anchorId: 'a_c1' },
      { sessionId: 'bulkC', anchorId: 'a_c2' },
      { sessionId: 'bulkC', anchorId: 'a_c3' },
      { sessionId: 'bulkC', anchorId: 'a_c4', baseUpdatedAt: '2000-01-01T00:00:00.000Z' },
    ],
    patch: { setTags: ['统一'] },
  })
  assert.equal(res.code, 200)
  assert.equal(res.payload.updated, 3)
  assert.equal(res.payload.skippedTotal, 1)
  assert.equal(res.payload.skipped[0].anchorId, 'a_c4')
  assert.match(res.payload.skipped[0].reason, /其它窗口/)

  // a_c1 挂到 a_c3 下会形成 c1→c3→c2→c1 循环
  const cyc = await call('bulk-update', {
    items: [{ sessionId: 'bulkC', anchorId: 'a_c1' }],
    patch: { parentId: 'a_c3' },
  })
  assert.equal(cyc.code, 200)
  assert.equal(cyc.payload.updated, 0)
  assert.equal(cyc.payload.skippedTotal, 1)
  assert.match(cyc.payload.skipped[0].reason, /循环/)
})

test('bulk-update：换上级与移出上级；标签移除忽略大小写', async () => {
  seedBatch('bulkD', [
    batchCard('bulkD', 'a_d1'),
    batchCard('bulkD', 'a_d2', { tags: ['Alpha', 'Beta'] }),
  ])
  const moved = await call('bulk-update', {
    items: [{ sessionId: 'bulkD', anchorId: 'a_d2' }],
    patch: { parentId: 'a_d1', removeTags: ['alpha'] },
  })
  assert.equal(moved.code, 200)
  assert.equal(moved.payload.updated, 1)
  const card = T.load('bulkD').anchors.a_d2
  assert.equal(card.parentId, 'a_d1')
  assert.equal(card.autoBindParent, false)
  assert.deepEqual(card.tags, ['Beta'])

  const cleared = await call('bulk-update', {
    items: [{ sessionId: 'bulkD', anchorId: 'a_d2' }],
    patch: { parentId: null },
  })
  assert.equal(cleared.payload.updated, 1)
  assert.equal(T.load('bulkD').anchors.a_d2.parentId, null)
})

test('bulk-update：空 patch / 空 items 被拒绝', async () => {
  const empty = await call('bulk-update', { items: [], patch: { status: 'done' } })
  assert.equal(empty.code, 400)
  const noField = await call('bulk-update', { items: [{ sessionId: 'bulkD', anchorId: 'a_d1' }], patch: {} })
  assert.equal(noField.code, 400)
  assert.match(noField.payload.error, /没有要修改/)
})

test('bulk-delete：软删除、子卡升顶层，restore 可批量撤销', async () => {
  seedBatch('bulkE', [
    batchCard('bulkE', 'a_e1'),
    batchCard('bulkE', 'a_e2'),
    batchCard('bulkE', 'a_e3', { parentId: 'a_e1' }),
  ])
  const res = await call('bulk-delete', {
    items: [{ sessionId: 'bulkE', anchorId: 'a_e1' }, { sessionId: 'bulkE', anchorId: 'a_e2' }],
  })
  assert.equal(res.code, 200)
  assert.equal(res.payload.removed, 2)
  const store = T.load('bulkE')
  assert.ok(store.anchors.a_e1.deletedAt)
  assert.ok(store.anchors.a_e2.deletedAt)
  assert.equal(store.anchors.a_e3.parentId, null)
  assert.equal(T.liveCards(store).length, 1)

  const undo = await call('restore', {
    items: [{ sessionId: 'bulkE', anchorId: 'a_e1' }, { sessionId: 'bulkE', anchorId: 'a_e2' }],
  })
  assert.equal(undo.code, 200)
  assert.equal(undo.payload.restored, 2)
  assert.equal(T.liveCards(T.load('bulkE')).length, 3)
})

test('cleanTags：单个 40 字、最多 20 个、忽略大小写去重', () => {
  const tags = T.cleanTags(['A', 'a', 'x'.repeat(60), ...Array.from({ length: 30 }, (_, i) => `t${i}`)])
  assert.equal(tags[0], 'A')
  assert.equal(tags[1].length, 40)
  assert.ok(tags.length <= 20)
})
