import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSseParser, friendlySseError } from './sse.js'

test('完整事件逐条回调', () => {
  const got = []
  const parser = createSseParser((d) => got.push(d))
  parser.push('data: 你好\n\ndata: 世界\n\n')
  parser.end()
  assert.deepEqual(got, ['你好', '世界'])
})

test('一行 data 被拆到多个 chunk 时不丢不碎', () => {
  const got = []
  const parser = createSseParser((d) => got.push(d))
  parser.push('data: {"con')
  parser.push('tent":"你')
  parser.push('好"}\n')
  parser.push('\n')
  parser.end()
  assert.deepEqual(got, ['{"content":"你好"}'])
})

test('多行 data 按规范用换行拼接，CRLF 与心跳行被正确处理', () => {
  const got = []
  const parser = createSseParser((d) => got.push(d))
  parser.push(': heartbeat\r\ndata: 第一行\r\ndata:第二行\r\n\r\n')
  parser.end()
  assert.deepEqual(got, ['第一行\n第二行'])
})

test('流结束时无空行收尾的最后一条不丢失', () => {
  const got = []
  const parser = createSseParser((d) => got.push(d))
  parser.push('data: 最后一条')
  parser.end()
  assert.deepEqual(got, ['最后一条'])
})

test('data 载荷保留首尾空格（流式 token 不能 trim）', () => {
  const got = []
  const parser = createSseParser((d) => got.push(d))
  parser.push('data: hello \n\ndata:  world\n\n')
  parser.end()
  // "data: hello " -> "hello "；"data:  world" 只去掉规范的一个空格 -> " world"
  assert.deepEqual(got, ['hello ', ' world'])
})

test('错误翻译成人话：取消 / 超时 / HTTP 状态 / 连不上', () => {
  assert.match(friendlySseError({ name: 'AbortError' }), /已停止/)
  assert.match(friendlySseError({ code: 'SSE_IDLE_TIMEOUT' }), /长时间没有返回/)
  assert.match(friendlySseError({ status: 404 }), /404/)
  assert.match(friendlySseError({ status: 500 }), /后端服务出错/)
  assert.match(friendlySseError(new TypeError('Failed to fetch')), /无法连接后端/)
})
