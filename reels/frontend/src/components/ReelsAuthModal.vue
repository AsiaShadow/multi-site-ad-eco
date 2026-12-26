<script setup lang="ts">
import { ref } from 'vue'
import { reelsApi } from '../api/client'
import ReelIcon from './ReelIcon.vue'
import { notify, reelsSession, refreshMe } from '../stores/session'

const mode = ref<'login' | 'register'>('login')
const username = ref('')
const password = ref('')
const remember = ref(true)
const auto = ref(false)
const busy = ref(false)
const err = ref('')

function fillDemo() {
  mode.value = 'login'
  username.value = 'user'
  password.value = 'Demo@2026'
  err.value = ''
}

async function resumeRemembered() {
  busy.value = true
  err.value = ''
  try {
    await reelsApi.resume()
    await refreshMe()
    reelsSession.authOpen = false
    notify('已通过已记住设备恢复登录', 'success')
  } catch (e: any) {
    err.value = e.message || '设备凭证已失效'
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
      await reelsApi.login({
        username: username.value.trim(),
        password: password.value,
        remember: remember.value,
        auto: auto.value
      })
      notify(`欢迎回到光年视界，${username.value.trim()}`, 'success')
    } else {
      await reelsApi.register({ username: username.value.trim(), password: password.value })
      notify('注册并登录成功', 'success')
    }
    await refreshMe()
    reelsSession.authOpen = false
  } catch (e: any) {
    err.value = e.message || '账号或密码不正确'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="reelsSession.authOpen" class="mask" @click.self="reelsSession.authOpen = false">
    <div class="box" role="dialog" aria-modal="true" aria-labelledby="reels-auth-title">
      <div class="top">
        <div>
          <h3 id="reels-auth-title">{{ mode === 'login' ? '登录光年视界' : '注册观众账号' }}</h3>
          <p class="sub">同步点赞收藏、播放进度与推荐偏好</p>
        </div>
        <button class="x" aria-label="关闭" @click="reelsSession.authOpen = false">
          <ReelIcon name="close" :size="15" />
        </button>
      </div>

      <div v-if="reelsSession.me.remembered" class="resume-box">
        <span>已记住账号 <strong>{{ reelsSession.me.remembered }}</strong></span>
        <button type="button" class="btn btn-rose btn-sm" :disabled="busy" @click="resumeRemembered">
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
            保持自动登录（会话过期后自动恢复）
          </label>
        </div>

        <div v-if="err" class="err" role="alert">
          <ReelIcon name="alert" :size="14" />
          <span>{{ err }}</span>
        </div>
        <button type="submit" class="btn btn-rose full" :disabled="busy">
          {{ busy ? '处理中…' : mode === 'login' ? '立即登录' : '注册并登录' }}
        </button>
      </form>

      <div class="quick">
        <span>快捷体验：</span>
        <button type="button" class="chip" @click="fillDemo">观众 user</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.72);
  backdrop-filter: blur(8px);
  display: grid;
  place-items: center;
  z-index: 120;
  padding: 16px;
}
.box {
  width: 100%;
  max-width: 400px;
  background: #14161c;
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 24px;
  color: #fff;
}
.top { display: flex; justify-content: space-between; margin-bottom: 14px; }
.top h3 { font-size: 19px; font-weight: 800; }
.sub { font-size: 12px; color: var(--text-2); margin-top: 2px; }
.x { width: 30px; height: 30px; border-radius: 50%; border: none; background: rgba(255,255,255,0.1); color: #fff; display: grid; place-items: center; cursor: pointer; }
.resume-box {
  margin-bottom: 14px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(244, 63, 94, 0.14);
  border: 1px solid rgba(244, 63, 94, 0.35);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px; background: #08090c; border-radius: 10px; margin-bottom: 16px; }
.t { border: none; background: transparent; color: var(--text-2); padding: 7px; border-radius: 8px; font-weight: 700; cursor: pointer; }
.t.active { background: #232632; color: #fff; }
.form { display: flex; flex-direction: column; gap: 12px; }
.form label { display: flex; flex-direction: column; gap: 5px; font-size: 13px; font-weight: 600; }
.form input:not([type='checkbox']) {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: #08090c;
  color: #fff;
  font-size: 14px;
}
.checks { background: rgba(255,255,255,0.05); padding: 10px; border-radius: 10px; display: flex; flex-direction: column; gap: 6px; }
.ck { flex-direction: row !important; align-items: center; gap: 8px !important; font-size: 12px !important; color: var(--text-2); font-weight: 500 !important; }
.err { display: flex; align-items: center; gap: 6px; background: rgba(239,68,68,0.16); color: #fca5a5; padding: 8px 12px; border-radius: 8px; font-size: 12px; }
.full { width: 100%; padding: 11px; }
.quick { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); font-size: 12px; color: var(--text-2); display: flex; align-items: center; gap: 8px; }
.chip { border: 1px solid var(--border-strong); background: rgba(255,255,255,0.06); color: #fff; border-radius: 999px; padding: 4px 11px; font-size: 12px; cursor: pointer; }
.chip:hover { background: rgba(255,255,255,0.14); }
</style>
