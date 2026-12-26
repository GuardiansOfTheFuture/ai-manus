<template>
  <div class="chat-container">
    <div class="chat-header">
      <div class="header-content">
        <button class="back-btn" @click="goHome">← 返回</button>
        <h1>💕 AI 恋爱大师</h1>
        <div class="chat-id">会话ID: {{ chatId }}</div>
      </div>
    </div>

    <div class="chat-messages" ref="messagesContainer">
      <div v-if="messages.length === 0" class="welcome-tip">
        <p>👋 欢迎使用 AI 恋爱大师！</p>
        <p>请输入您的情感问题，我会尽力为您提供帮助。</p>
      </div>

      <div
        v-for="(msg, index) in messages"
        :key="index"
        :class="['message', msg.role === 'user' ? 'user-message' : 'ai-message']"
      >
        <div class="avatar">{{ msg.role === 'user' ? '👤' : '💕' }}</div>
        <div class="message-content">
          <div class="message-text" v-html="msg.content"></div>
          <div v-if="msg.thought" class="thought-container">
            <div class="thought-header" @click="toggleThought(index)">
              <span class="thought-icon">{{ msg.thoughtExpanded ? '▼' : '▶' }}</span>
              <span>思考过程</span>
            </div>
            <div v-if="msg.thoughtExpanded" class="thought-content" v-html="msg.thought"></div>
          </div>
          <div class="message-time">{{ msg.time }}</div>
        </div>
      </div>

      <div v-if="isLoading" class="message ai-message">
        <div class="avatar">💕</div>
        <div class="message-content">
          <div class="message-text loading">
            <span class="loading-dot">.</span>
            <span class="loading-dot">.</span>
            <span class="loading-dot">.</span>
          </div>
        </div>
      </div>
    </div>

    <div class="chat-input-area">
      <div class="input-wrapper">
        <textarea
          v-model="inputMessage"
          @keydown.enter.exact="sendMessage"
          placeholder="输入您的情感问题..."
          rows="1"
        ></textarea>
        <button v-if="isLoading" class="send-btn stop-btn" @click="stopGenerating">
          停止生成
        </button>
        <button v-else class="send-btn" @click="sendMessage" :disabled="!inputMessage.trim()">
          发送
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { streamSse, friendlySseError } from '../utils/sse'

const router = useRouter()
const messagesContainer = ref(null)
const messages = ref([])
const inputMessage = ref('')
const isLoading = ref(false)
const chatId = ref('')

onMounted(() => {
  chatId.value = generateChatId()
})

const generateChatId = () => {
  return 'love_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9)
}

let abortController = null

const stopGenerating = () => {
  abortController?.abort()
}

onUnmounted(stopGenerating)

const goHome = () => {
  stopGenerating()
  router.push('/')
}

const scrollToBottom = () => {
  nextTick(() => {
    if (messagesContainer.value) {
      messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
    }
  })
}

const toggleThought = (index) => {
  messages.value[index].thoughtExpanded = !messages.value[index].thoughtExpanded
  scrollToBottom()
}

const sendMessage = async () => {
  const message = inputMessage.value.trim()
  if (!message || isLoading.value) return

  messages.value.push({
    role: 'user',
    content: message,
    time: new Date().toLocaleTimeString()
  })
  inputMessage.value = ''
  isLoading.value = true
  scrollToBottom()

  const aiMsgIndex = messages.value.length
  messages.value.push({
    role: 'ai',
    content: '',
    thought: '',
    thoughtExpanded: false,
    time: new Date().toLocaleTimeString()
  })
  abortController = new AbortController()

  try {
    // streamSse 负责增量解析 SSE、HTTP 错误检查、空闲超时与取消；
    // 这里只处理每条完整的 data 载荷，不再按网络 chunk 硬切行
    await streamSse(
      `/api/ai/love_app/chat/sse?message=${encodeURIComponent(message)}&chatId=${encodeURIComponent(chatId.value)}`,
      {
        signal: abortController.signal,
        onData: (line) => {
          if (!line) return
          if (line.includes('思考完成') || line.includes('Step ')) {
            messages.value[aiMsgIndex].thought += line + '<br>'
          } else {
            const processedLine = line
              .replace(/\n/g, '<br>')
              .replace(/^\s*•\s*/gm, '<span style="display: block; margin-left: 20px;">• </span>')
              .replace(/^\s*✓\s*/gm, '<span style="display: block; margin-left: 20px;">✓ </span>')
            messages.value[aiMsgIndex].content += processedLine
          }
          scrollToBottom()
        }
      }
    )
    if (!messages.value[aiMsgIndex].content && !messages.value[aiMsgIndex].thought) {
      messages.value[aiMsgIndex].content = '后端没有返回内容，请稍后重试。'
    }
  } catch (error) {
    // 用户主动停止不算错误：保留已生成内容，只补一句提示
    const tip = friendlySseError(error)
    messages.value[aiMsgIndex].content = messages.value[aiMsgIndex].content
      ? `${messages.value[aiMsgIndex].content}<br><em>${tip}</em>`
      : tip
  } finally {
    isLoading.value = false
    abortController = null
    scrollToBottom()
  }
}
</script>

<style scoped>
.chat-container {
  width: 100%;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: #f0f2f5;
}

.chat-header {
  background: linear-gradient(135deg, #e91e63 0%, #ff5722 100%);
  color: white;
  padding: 16px 24px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.header-content {
  display: flex;
  align-items: center;
  gap: 16px;
}

.back-btn {
  background: rgba(255, 255, 255, 0.2);
  border: none;
  color: white;
  padding: 8px 16px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 14px;
  transition: background 0.3s;
}

.back-btn:hover {
  background: rgba(255, 255, 255, 0.3);
}

.header-content h1 {
  font-size: 24px;
  margin: 0;
}

.chat-id {
  margin-left: auto;
  font-size: 12px;
  background: rgba(255, 255, 255, 0.2);
  padding: 4px 12px;
  border-radius: 12px;
}

.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.welcome-tip {
  text-align: center;
  color: #666;
  padding: 40px;
  font-size: 16px;
}

.welcome-tip p {
  margin: 8px 0;
}

.message {
  display: flex;
  gap: 12px;
  max-width: 70%;
}

.user-message {
  align-self: flex-end;
  flex-direction: row-reverse;
}

.ai-message {
  align-self: flex-start;
}

.avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #e0e0e0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  flex-shrink: 0;
}

.user-message .avatar {
  background: #2196f3;
}

.ai-message .avatar {
  background: #e91e63;
}

.message-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.message-text {
  padding: 12px 16px;
  border-radius: 16px;
  line-height: 1.5;
  word-break: break-word;
}

.user-message .message-text {
  background: #2196f3;
  color: white;
  border-bottom-right-radius: 4px;
}

.ai-message .message-text {
  background: white;
  color: #333;
  border-bottom-left-radius: 4px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
}

.message-time {
  font-size: 11px;
  color: #999;
}

.user-message .message-time {
  text-align: right;
}

.thought-container {
  margin-top: 8px;
  border-top: 1px solid #f0f0f0;
  padding-top: 8px;
}

.thought-header {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 12px;
  color: #666;
  padding: 4px 0;
}

.thought-icon {
  font-size: 10px;
  transition: transform 0.3s;
}

.thought-content {
  margin-top: 8px;
  padding: 12px;
  background: #f9f9f9;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.4;
  color: #555;
  border-left: 3px solid #e91e63;
}

.loading {
  display: flex;
  gap: 4px;
}

.loading-dot {
  animation: bounce 1.4s infinite ease-in-out;
}

.loading-dot:nth-child(1) { animation-delay: 0s; }
.loading-dot:nth-child(2) { animation-delay: 0.2s; }
.loading-dot:nth-child(3) { animation-delay: 0.4s; }

@keyframes bounce {
  0%, 80%, 100% { opacity: 0; }
  40% { opacity: 1; }
}

.chat-input-area {
  background: white;
  padding: 16px 24px;
  border-top: 1px solid #e0e0e0;
}

.input-wrapper {
  display: flex;
  gap: 12px;
  align-items: flex-end;
}

.input-wrapper textarea {
  flex: 1;
  padding: 12px 16px;
  border: 1px solid #e0e0e0;
  border-radius: 24px;
  resize: none;
  font-size: 14px;
  outline: none;
  transition: border-color 0.3s;
  font-family: inherit;
}

.input-wrapper textarea:focus {
  border-color: #e91e63;
}

.send-btn {
  padding: 12px 24px;
  background: linear-gradient(135deg, #e91e63 0%, #ff5722 100%);
  color: white;
  border: none;
  border-radius: 24px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 600;
  transition: all 0.3s;
}

.send-btn:hover:not(:disabled) {
  transform: scale(1.05);
}

.stop-btn {
  background: #757575;
}

.send-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
