// SSE（Server-Sent Events）流式请求工具。
//
// 为什么不用裸 fetch + chunk.split('\n')：
// 1. 网络 chunk 的边界是任意的，一行 data: 可能被拆到两个 chunk 里，
//    直接按 chunk 切行会把半行当完整消息；
// 2. TextDecoder 不带 { stream: true } 时，跨 chunk 的多字节字符
//    （如中文）会被解码成乱码 �；
// 3. 后端报错（404/500）或长时间无数据时，需要给用户人话提示，
//    而不是把错误页当回复内容渲染。
//
// 本模块提供增量解析器（可单测）+ 带取消/空闲超时的流式请求封装。

/**
 * 增量 SSE 解析器：喂入任意切分的文本块，逐条回调完整事件的 data 载荷。
 * 支持多行 data:（按规范用 \n 拼接）、CRLF、注释/心跳行（以 : 开头）。
 */
export function createSseParser(onData) {
  let buffer = ''
  let dataLines = []

  const dispatch = () => {
    if (dataLines.length > 0) {
      onData(dataLines.join('\n'))
      dataLines = []
    }
  }

  const handleLine = (line) => {
    if (line === '') {
      dispatch() // 空行 = 一个事件结束
      return
    }
    if (line.startsWith(':')) return // 注释 / 心跳
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'data') dataLines.push(value)
    // event: / id: / retry: 本项目后端不用，忽略即可
  }

  return {
    push(chunk) {
      buffer += chunk
      let idx
      while ((idx = buffer.indexOf('\n')) !== -1) {
        let line = buffer.slice(0, idx)
        buffer = buffer.slice(idx + 1)
        if (line.endsWith('\r')) line = line.slice(0, -1)
        handleLine(line)
      }
    },
    // 流结束时调用：处理最后一行没有换行符、事件没有空行收尾的情况
    end() {
      if (buffer) {
        handleLine(buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer)
        buffer = ''
      }
      dispatch()
    }
  }
}

/** 把底层错误翻译成人话，区分用户主动取消 / 连不上后端 / 后端报错。 */
export function friendlySseError(error) {
  if (error?.name === 'AbortError') return '已停止生成。'
  if (error?.code === 'SSE_IDLE_TIMEOUT') {
    return '后端长时间没有返回数据，已自动停止。可以稍后重试，或确认后端服务是否正常运行。'
  }
  if (typeof error?.status === 'number') {
    if (error.status === 404) return '请求的接口不存在（404），请确认后端服务已启动且版本匹配。'
    if (error.status >= 500) return `后端服务出错（${error.status}），请稍后重试或查看后端日志。`
    return `请求失败（${error.status}），请稍后重试。`
  }
  return '无法连接后端服务，请确认后端已启动（默认 http://localhost:8888）后重试。'
}

/**
 * 发起 SSE 流式请求，逐条回调 data 载荷。
 * @param {string} url
 * @param {{ onData: (data: string) => void, signal?: AbortSignal,
 *           idleTimeoutMs?: number }} options
 *        idleTimeoutMs：多久没收到任何数据就判定卡死并中断（默认 3 分钟，
 *        与后端 SseEmitter 的 180 秒超时对齐）。传 0 关闭。
 */
export async function streamSse(url, { onData, signal, idleTimeoutMs = 180000 } = {}) {
  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onExternalAbort, { once: true })
  }

  let idleTimer = null
  let timedOut = false
  const armIdleTimer = () => {
    if (!idleTimeoutMs) return
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, idleTimeoutMs)
  }

  try {
    armIdleTimer()
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'text/event-stream' }
    })
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`)
      error.status = response.status
      throw error
    }
    if (!response.body) throw new Error('当前浏览器不支持流式响应')

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    const parser = createSseParser(onData)
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      armIdleTimer()
      // stream: true 让解码器保留跨 chunk 的不完整多字节序列，避免中文乱码
      parser.push(decoder.decode(value, { stream: true }))
    }
    parser.push(decoder.decode())
    parser.end()
  } catch (error) {
    if (timedOut) {
      const timeoutError = new Error('SSE idle timeout')
      timeoutError.code = 'SSE_IDLE_TIMEOUT'
      throw timeoutError
    }
    throw error
  } finally {
    clearTimeout(idleTimer)
    if (signal) signal.removeEventListener('abort', onExternalAbort)
  }
}
