<script setup lang="ts">
import { ref } from 'vue'
import { api } from '../api/client'
import Icon from './Icon.vue'
import { notify, refreshMe, session } from '../stores/session'

const mode = ref<'login' | 'register'>('login')
const username = ref('')
const password = ref('')
const remember = ref(true)
const auto = ref(false)
const submitting = ref(false)
const errorMsg = ref('')

function fillDemo(u: string, p: string) {
  mode.value = 'login'
  username.value = u
  password.value = p
  errorMsg.value = ''
}

async function resumeRemembered() {
  submitting.value = true
  errorMsg.value = ''
  try {
    await api.resume()
    await refreshMe()
    session.authOpen = false
    notify('已通过已记住设备恢复登录', 'success')
  } catch (e: any) {
    errorMsg.value = e.message || '设备凭证已失效，请重新输入密码'
  } finally {
    submitting.value = false
  }
}

async function submit() {
  if (!username.value.trim() || !password.value) {
    errorMsg.value = '请输入用户名和密码'
    return
  }
  submitting.value = true
  errorMsg.value = ''
  try {
    if (mode.value === 'login') {
      await api.login({
        username: username.value.trim(),
        password: password.value,
        remember: remember.value,
        auto: auto.value
      })
      notify(`欢迎回来，${username.value.trim()}`, 'success')
    } else {
      await api.register({
        username: username.value.trim(),
        password: password.value
      })
      notify('注册并登录成功', 'success')
    }
    await refreshMe()
    session.authOpen = false
  } catch (e: any) {
    errorMsg.value = e.message || '账号或密码不正确'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div v-if="session.authOpen" class="modal-mask" @click.self="session.authOpen = false">
    <div class="modal-box card" role="dialog" aria-modal="true" aria-labelledby="mall-auth-title">
      <div class="modal-top">
        <div>
          <h3 id="mall-auth-title">{{ mode === 'login' ? '登录星选商城' : '创建星选会员账号' }}</h3>
          <p class="muted">管理收藏、购物袋与个性化推荐偏好</p>
        </div>
        <button class="close-btn" @click="session.authOpen = false" aria-label="关闭">
          <Icon name="close" :size="16" />
        </button>
      </div>

      <div v-if="session.me.remembered" class="resume-banner">
        <div>
          <strong>已记住本机账号：{{ session.me.remembered }}</strong>
          <p>免输密码，确认即可继续使用</p>
        </div>
        <button type="button" class="btn btn-accent btn-sm" :disabled="submitting" @click="resumeRemembered">
          确认继续
        </button>
      </div>

      <div class="mode-tabs">
        <button :class="['tab', { active: mode === 'login' }]" @click="mode = 'login'">账号登录</button>
        <button :class="['tab', { active: mode === 'register' }]" @click="mode = 'register'">新用户注册</button>
      </div>

      <form class="auth-form" @submit.prevent="submit">
        <label class="field">
          <span>用户名</span>
          <input
            v-model="username"
            class="input"
            name="username"
            autocomplete="username"
            placeholder="请输入用户名"
          />
        </label>

        <label class="field">
          <span>密码</span>
          <input
            v-model="password"
            class="input"
            type="password"
            name="password"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            placeholder="请输入密码"
          />
        </label>

        <div v-if="mode === 'login'" class="checks">
          <label class="check-label">
            <input v-model="remember" type="checkbox" />
            <span>记住我（下次免输密码确认登录）</span>
          </label>
          <label class="check-label">
            <input v-model="auto" type="checkbox" @change="auto && (remember = true)" />
            <span>保持自动登录（会话过期后自动续期）</span>
          </label>
        </div>

        <div v-if="errorMsg" class="err-box" role="alert">
          <Icon name="alert" :size="15" />
          <span>{{ errorMsg }}</span>
        </div>

        <button class="btn btn-primary full-btn" type="submit" :disabled="submitting">
          {{ submitting ? '处理中…' : mode === 'login' ? '立即登录' : '注册并登录' }}
        </button>
      </form>

      <div class="quick-bar">
        <span class="quick-title">快捷体验：</span>
        <button type="button" class="quick-chip" @click="fillDemo('user', 'Demo@2026')">
          会员 user
        </button>
        <button type="button" class="quick-chip merchant" @click="fillDemo('merchant', 'Demo@2026')">
          商家 merchant
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(17, 19, 21, 0.56);
  backdrop-filter: blur(6px);
  display: grid;
  place-items: center;
  z-index: 100;
  padding: 16px;
}
.modal-box {
  width: 100%;
  max-width: 420px;
  padding: 24px;
  box-shadow: var(--shadow-lg);
}
.modal-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 16px;
}
.modal-top h3 {
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.01em;
}
.muted {
  font-size: 12.5px;
  color: var(--ink-3);
  margin-top: 2px;
}
.close-btn {
  border: none;
  background: var(--surface-soft);
  color: var(--ink-2);
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.close-btn:hover {
  background: var(--border);
  color: var(--ink);
}
.resume-banner {
  margin-bottom: 14px;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--accent-soft);
  border: 1px solid #fecdd3;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.resume-banner strong { font-size: 13px; color: #9f1239; }
.resume-banner p { font-size: 11.5px; color: #be123c; margin-top: 2px; }
.mode-tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  background: var(--surface-soft);
  border-radius: 10px;
  margin-bottom: 16px;
}
.tab {
  border: none;
  background: transparent;
  padding: 8px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-2);
  cursor: pointer;
}
.tab.active {
  background: #fff;
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}
.auth-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
}
.checks {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--surface-soft);
  padding: 10px 12px;
  border-radius: 10px;
}
.check-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ink-2);
  cursor: pointer;
}
.err-box {
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fef2f2;
  color: #b91c1c;
  border: 1px solid #fecaca;
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 13px;
}
.full-btn {
  width: 100%;
  padding: 11px;
}
.quick-bar {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.quick-title {
  font-size: 12px;
  color: var(--ink-3);
}
.quick-chip {
  border: 1px solid var(--border-strong);
  background: #fff;
  border-radius: 999px;
  padding: 4px 11px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-2);
  cursor: pointer;
}
.quick-chip:hover {
  border-color: var(--ink);
  color: var(--ink);
}
.quick-chip.merchant {
  border-color: #fecdd3;
  color: var(--accent);
  background: var(--accent-soft);
}
</style>
