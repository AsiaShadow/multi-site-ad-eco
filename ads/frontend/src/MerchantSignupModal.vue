<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Building2,
  UserRound,
  LockKeyhole,
  Eye,
  EyeOff,
  Store,
  Phone,
  ShieldCheck,
  ArrowRight,
  CheckCircle2
} from 'lucide-vue-next'

type Row = Record<string, any>

const props = defineProps<{
  api: (path: string, body?: Row) => Promise<Row>
}>()

const emit = defineEmits<{
  (e: 'registered', payload: { username: string; password: string; site: string; name: string }): void
}>()

const kind = ref<'PERSONAL' | 'COMPANY'>('PERSONAL')
const name = ref('')
const contact = ref('')
const username = ref('')
const password = ref('')
const showPwd = ref(false)
const agreed = ref(false)
const busy = ref(false)
const error = ref('')
const touched = ref({ name: false, contact: false, username: false, password: false })

const nameHint = computed(() => {
  if (!touched.value.name) return ''
  return name.value.trim().length >= 2 ? '' : '请输入至少 2 个字的展示名称'
})

const contactHint = computed(() => {
  if (!touched.value.contact) return ''
  const v = contact.value.trim()
  if (!v) return '请填写手机号或邮箱，便于审核与异常通知'
  const okEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
  const okPhone = /^[\d+\-\s]{7,20}$/.test(v)
  return okEmail || okPhone ? '' : '建议填写常用邮箱或联系电话'
})

const usernameHint = computed(() => {
  if (!touched.value.username) return ''
  const v = username.value.trim()
  if (v.length < 3) return '账号至少 3 个字符'
  if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(v)) return '账号支持字母、数字、下划线、点或短横线'
  return ''
})

const passwordStrength = computed(() => {
  const p = password.value
  if (!p) return { label: '', level: 0 }
  if (p.length < 8) return { label: `还差 ${8 - p.length} 位`, level: 1 }
  let score = 1
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) score++
  if (/\d/.test(p)) score++
  if (/[^a-zA-Z0-9]/.test(p) || p.length >= 12) score++
  if (score >= 3) return { label: '强度：高', level: 3 }
  return { label: '强度：中', level: 2 }
})

const readyCount = computed(() => {
  let n = 0
  if (name.value.trim().length >= 2) n++
  if (contact.value.trim().length >= 5) n++
  if (username.value.trim().length >= 3) n++
  if (password.value.length >= 8) n++
  if (agreed.value) n++
  return n
})

async function submit() {
  if (busy.value) return
  touched.value = { name: true, contact: true, username: true, password: true }
  error.value = ''
  if (!name.value.trim()) {
    error.value = '请填写商家或店铺展示名'
    return
  }
  if (!contact.value.trim()) {
    error.value = '请填写手机号或邮箱等联系渠道'
    return
  }
  if (username.value.trim().length < 3) {
    error.value = '登录账号至少 3 个字符'
    return
  }
  if (password.value.length < 8) {
    error.value = '登录密码至少 8 位'
    return
  }
  if (!agreed.value) {
    error.value = '请先确认推广合规与模拟环境声明'
    return
  }
  busy.value = true
  try {
    const res = await props.api('console/merchant', {
      username: username.value.trim(),
      password: password.value,
      name: name.value.trim(),
      contact: contact.value.trim(),
      kind: kind.value
    })
    emit('registered', {
      username: username.value.trim(),
      password: password.value,
      site: String(res?.site || ''),
      name: name.value.trim()
    })
  } catch (e: any) {
    error.value = e?.message || '注册失败，请检查填写内容后重试'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="merchant-reg" @submit.prevent="submit">
    <div class="reg-intro">
      <p class="reg-lead">
        无需自建网站、域名或接入 SDK。开户后即可粘贴淘宝、天猫、京东或 Amazon 商品链接，上传素材并领取模拟预算自助投放。
      </p>
      <span class="reg-progress" aria-live="polite">
        <CheckCircle2 v-if="readyCount === 5" />
        完成度 {{ readyCount }} / 5
      </span>
    </div>

    <div class="kind-grid" role="radiogroup" aria-label="广告主主体类型">
      <button
        type="button"
        role="radio"
        :aria-checked="kind === 'PERSONAL'"
        :class="['kind-card', { picked: kind === 'PERSONAL' }]"
        @click="kind = 'PERSONAL'"
      >
        <span class="k-ico"><UserRound /></span>
        <div>
          <strong>个人商家 / 网店主</strong>
          <small>适合淘宝、天猫、京东等个人店铺直接投流</small>
        </div>
      </button>
      <button
        type="button"
        role="radio"
        :aria-checked="kind === 'COMPANY'"
        :class="['kind-card', { picked: kind === 'COMPANY' }]"
        @click="kind = 'COMPANY'"
      >
        <span class="k-ico"><Building2 /></span>
        <div>
          <strong>企业广告主</strong>
          <small>适合品牌方、多店铺团队统一管理推广计划</small>
        </div>
      </button>
    </div>

    <!-- 严格保持 4 个非 checkbox input 的既有顺序，确保 v3-test.mjs 自动化兼容 -->
    <div class="pair">
      <label>
        {{ kind === 'PERSONAL' ? '店铺 / 商家展示名' : '企业 / 品牌展示名' }}
        <div class="input">
          <Store />
          <input
            v-model.trim="name"
            required
            maxlength="60"
            :placeholder="kind === 'PERSONAL' ? '例如：山野好物严选店' : '例如：星声科技官方店'"
            @blur="touched.name = true"
          />
        </div>
        <small v-if="nameHint" class="field-hint warn">{{ nameHint }}</small>
      </label>

      <label>
        联系方式（手机号或邮箱）
        <div class="input">
          <Phone />
          <input
            v-model.trim="contact"
            required
            maxlength="80"
            placeholder="例如：shop@example.org 或 138****0000"
            @blur="touched.contact = true"
          />
        </div>
        <small v-if="contactHint" class="field-hint warn">{{ contactHint }}</small>
      </label>
    </div>

    <div class="pair">
      <label>
        登录账号
        <div class="input">
          <UserRound />
          <input
            v-model.trim="username"
            required
            minlength="3"
            maxlength="40"
            autocomplete="username"
            placeholder="3–40 位字母、数字或下划线"
            @blur="touched.username = true"
          />
        </div>
        <small v-if="usernameHint" class="field-hint warn">{{ usernameHint }}</small>
      </label>

      <label>
        登录密码
        <div class="input">
          <LockKeyhole />
          <input
            v-model="password"
            :type="showPwd ? 'text' : 'password'"
            required
            minlength="8"
            maxlength="128"
            autocomplete="new-password"
            placeholder="至少 8 位密码"
            @blur="touched.password = true"
          />
          <button type="button" class="eye-btn" aria-label="显示或隐藏密码" @click="showPwd = !showPwd">
            <EyeOff v-if="showPwd" />
            <Eye v-else />
          </button>
        </div>
        <small
          v-if="passwordStrength.label"
          :class="['field-hint', passwordStrength.level === 3 ? 'ok' : passwordStrength.level === 1 ? 'warn' : '']"
        >
          {{ passwordStrength.label }}
        </small>
      </label>
    </div>

    <label class="reg-check">
      <input v-model="agreed" type="checkbox" required />
      <span>
        我确认所提交商品链接与推广素材具备合法推广权，知晓本演示平台使用模拟预算且外链广告暂不回传站外成交数据。
      </span>
    </label>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <button type="submit" class="primary wide" :disabled="busy">
      {{ busy ? '正在开户并登录…' : '立即开户并进入工作台' }}
      <ArrowRight />
    </button>

    <div class="reg-note">
      <ShieldCheck />
      <span>开户自动分配独立钱包与模拟投放金，不涉及真实支付扣款</span>
    </div>
  </form>
</template>

<style scoped>
.merchant-reg {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.reg-intro {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.reg-lead {
  flex: 1;
  min-width: 200px;
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--ink-2);
}
.reg-progress {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--blue-soft);
  color: var(--blue);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.reg-progress svg {
  width: 14px;
  height: 14px;
  color: var(--emerald);
}
.kind-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.kind-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  text-align: left;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid var(--line-strong);
  background: var(--surface-subtle);
  color: var(--ink);
  min-width: 0;
}
.kind-card:hover {
  border-color: var(--blue-border);
  background: var(--blue-soft);
}
.kind-card.picked {
  border-color: var(--blue);
  background: var(--blue-soft);
  box-shadow: 0 0 0 2px var(--blue-ring);
}
.k-ico {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: #ffffff;
  border: 1px solid var(--line);
  color: var(--blue);
  display: grid;
  place-items: center;
  flex: none;
}
.kind-card strong {
  display: block;
  font-size: 13.5px;
  color: var(--ink);
}
.kind-card small {
  display: block;
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--sub);
}
.merchant-reg label {
  margin: 0;
}
.field-hint {
  display: block;
  margin-top: 4px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--sub);
}
.field-hint.warn {
  color: var(--amber);
}
.field-hint.ok {
  color: var(--emerald);
}
.eye-btn {
  width: 28px;
  height: 28px;
  color: var(--sub);
}
.reg-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 11px 12px;
  border-radius: 10px;
  background: var(--surface-subtle);
  border: 1px solid var(--line);
  font-weight: 500;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ink-2);
  cursor: pointer;
}
.reg-check input {
  margin-top: 2px;
  flex: none;
}
.reg-note {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  color: var(--sub);
  padding-top: 4px;
}
.reg-note svg {
  width: 14px;
  height: 14px;
  color: var(--emerald);
}
@media (max-width: 560px) {
  .kind-grid,
  .pair {
    grid-template-columns: 1fr;
  }
  .pair {
    gap: 12px;
  }
}
</style>
