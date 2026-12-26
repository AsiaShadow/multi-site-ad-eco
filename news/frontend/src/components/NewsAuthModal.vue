<script setup lang="ts">
import { ref } from 'vue'
import { newsApi } from '../api/client'
import NewsIcon from './NewsIcon.vue'
import { newsSession, notify, refreshMe } from '../stores/session'

const mode = ref<'login' | 'register'>('login')
const username = ref('')
const password = ref('')
const remember = ref(true)
const auto = ref(false)
const busy = ref(false)
const err = ref('')

function fillUser() {
  mode.value = 'login'
  username.value = 'user'
  password.value = 'Demo@2026'
  err.value = ''
}

async function resumeRemembered() {
  busy.value = true
  err.value = ''
  try {
    await newsApi.resume()
    await refreshMe()
    newsSession.authOpen = false
    notify('已通过已记住设备恢复登录', 'success')
  } catch (e: any) {
    err.value = e.message || '设备凭证已失效，请重新登录'
  } finally {
    busy.value = false
  }
}

async function submit() {
  if (!username.value.trim() || !password.value) {
    err.value = '请输入用户名和密码'
    return
  }
  busy.value = true
  err.value = ''
  try {
    if (mode.value === 'login') {
      await newsApi.login({
        username: username.value.trim(),
        password: password.value,
        remember: remember.value,
        auto: auto.value
      })
      notify(`欢迎回到潮汐资讯，${username.value.trim()}`, 'success')
    } else {
      await newsApi.register({ username: username.value.trim(), password: password.value })
      notify('注册并登录成功', 'success')
    }
    await refreshMe()
    newsSession.authOpen = false
  } catch (e: any) {
    err.value = e.message || '账号或密码不正确'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="newsSession.authOpen" class="mask" @click.self="newsSession.authOpen = false">
    <div class="box card" role="dialog" aria-modal="true" aria-labelledby="news-auth-title">
      <div class="top">
        <div>
          <h3 id="news-auth-title">{{ mode === 'login' ? '登录潮汐资讯' : '注册读者账号' }}</h3>
          <p class="sub">同步收藏夹、评论互动与推荐偏好</p>
        </div>
        <button class="x" aria-label="关闭" @click="newsSession.authOpen = false">
          <NewsIcon name="close" :size="15" />
        </button>
      </div>

      <div v-if="newsSession.me.remembered" class="resume-box">
        <span>已记住本机账号 <strong>{{ newsSession.me.remembered }}</strong></span>
        <button type="button" class="btn btn-crimson btn-sm" :disabled="busy" @click="resumeRemembered">
          免密继续
        </button>
      </div>

      <div class="tabs">
        <button :class="['t', { active: mode === 'login' }]" @click="mode = 'login'">登录</button>
        <button :class="['t', { active: mode === 'register' }]" @click="mode = 'register'">注册</button>
      </div>

      <form class="form" @submit.prevent="submit">
        <label>
          <span>用户名</span>
          <input v-model="username" name="username" autocomplete="username" placeholder="请输入用户名" />
        </label>
        <label>
          <span>密码</span>
          <input
            v-model="password"
            type="password"
            name="password"
            :autocomplete="mode === 'login' ? 'current-password' : 'new-password'"
            placeholder="请输入密码"
          />
        </label>

        <div v-if="mode === 'login'" class="checks">
          <label class="ck"><input v-model="remember" type="checkbox" /> 记住我（下次确认即可免密登录）</label>
          <label class="ck">
            <input v-model="auto" type="checkbox" @change="auto && (remember = true)" />
            保持自动登录（会话失效后自动续期）
          </label>
        </div>

        <div v-if="err" class="err" role="alert">
          <NewsIcon name="alert" :size="14" />
          <span>{{ err }}</span>
        </div>
        <button type="submit" class="btn btn-primary full" :disabled="busy">
          {{ busy ? '处理中…' : mode === 'login' ? '立即登录' : '注册并登录' }}
        </button>
      </form>

      <div class="quick">
        <span>快捷体验：</span>
        <button type="button" class="chip" @click="fillUser">读者 user</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  background: rgba(20, 20, 22, 0.56);
  backdrop-filter: blur(5px);
  display: grid;
  place-items: center;
  z-index: 100;
  padding: 16px;
}
.box { width: 100%; max-width: 400px; padding: 24px; }
.top { display: flex; justify-content: space-between; margin-bottom: 14px; }
.top h3 { font-family: var(--serif); font-size: 20px; font-weight: 800; }
.sub { font-size: 12px; color: var(--ink-3); margin-top: 2px; }
.x { width: 30px; height: 30px; border-radius: 50%; border: none; background: var(--surface-soft); color: var(--ink-2); display: grid; place-items: center; cursor: pointer; }
.resume-box {
  margin-bottom: 14px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #991b1b;
}
.tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px; background: var(--surface-soft); border-radius: 10px; margin-bottom: 16px; }
.t { border: none; background: transparent; padding: 7px; border-radius: 8px; font-weight: 600; color: var(--ink-2); cursor: pointer; }
.t.active { background: #fff; color: var(--ink); box-shadow: var(--shadow-sm); }
.form { display: flex; flex-direction: column; gap: 12px; }
.form label { display: flex; flex-direction: column; gap: 5px; font-size: 13px; font-weight: 600; }
.form input:not([type='checkbox']) {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  font-size: 14px;
}
.checks { background: var(--surface-soft); padding: 10px; border-radius: 10px; display: flex; flex-direction: column; gap: 6px; }
.ck { flex-direction: row !important; align-items: center; gap: 8px !important; font-weight: 500 !important; font-size: 12px !important; color: var(--ink-2); }
.err { display: flex; align-items: center; gap: 6px; background: #fef2f2; color: #b91c1c; padding: 8px 12px; border-radius: 8px; font-size: 12px; }
.full { width: 100%; padding: 10px; }
.quick { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); font-size: 12px; color: var(--ink-3); display: flex; align-items: center; gap: 8px; }
.chip { border: 1px solid var(--border-strong); background: #fff; border-radius: 999px; padding: 4px 11px; font-size: 12px; font-weight: 600; color: var(--ink-2); cursor: pointer; }
.chip:hover { border-color: var(--ink); color: var(--ink); }
</style>
