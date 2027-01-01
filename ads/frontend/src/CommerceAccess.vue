<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Store
} from 'lucide-vue-next'

type Row = Record<string, any>
type LangKey = 'curl' | 'node' | 'python'
type SnippetKey = 'check-sandbox' | 'check-live' | 'visitor' | 'identity' | 'catalog-v2' | 'sku' | 'measurement' | 'arrive' | 'order'

const props = defineProps<{
  adsOrigin?: string
  member: Row
  busy?: boolean
  syncing?: boolean
}>()

const emit = defineEmits<{
  (e: 'toggle-privacy', enabled: boolean): void
  (e: 'rotate'): void
  (e: 'refresh'): void
  (e: 'notify', text: string, bad?: boolean): void
}>()

const lang = ref<LangKey>('curl')
const snippet = ref<SnippetKey>('check-live')
const copied = ref(false)
const auditVerified = ref(false)
const confirmDisable = ref(false)

watch(
  () => [props.member.site, props.member.privacyEnabled, props.member.checked_at],
  () => {
    auditVerified.value = false
    confirmDisable.value = false
  }
)

const apiBase = computed(() => {
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : ''
  return `${props.adsOrigin || origin}/ads/api`
})

const siteKey = computed(() => String(props.member.site || ''))
const memberOrigin = computed(() =>
  String(props.member.origin || 'https://shop.example.org').replace(/\/+$/, '')
)
const isActive = computed(() => props.member.status === 'ACTIVE')
const isLiveChecked = computed(() => Boolean(props.member.checked_at))
const isPrivacyEnabled = computed(() => Boolean(props.member.privacyEnabled))

const stages = computed(() => [
  {
    step: 1,
    title: '站点登记与签发凭证',
    done: Boolean(props.member.origin),
    detail: isActive.value ? '已登记外部电商源，仅限后端调用' : '当前账户已冻结，请先恢复状态'
  },
  {
    step: 2,
    title: 'v3 live 联调核验',
    done: isLiveChecked.value,
    detail: isLiveChecked.value
      ? `已核验 · ${props.member.checked_at}`
      : '待调用 POST /ads/api/v3/check（environment=live，不传 slot）'
  },
  {
    step: 3,
    title: '审批开通合作广告',
    done: isPrivacyEnabled.value,
    detail: isPrivacyEnabled.value
      ? '已开通 · 支持访客 v3 授权与免输码账号关联'
      : isLiveChecked.value
        ? 'live 联调已通过，待管理员核准开通'
        : '需先完成 live 联调并更新 checked_at'
  }
])

const snippetTabs: Array<{ key: SnippetKey; label: string }> = [
  { key: 'check-sandbox', label: '联调 · sandbox' },
  { key: 'check-live', label: '联调 · live' },
  { key: 'visitor', label: '访客 v3' },
  { key: 'identity', label: '免输码账号' },
  { key: 'catalog-v2', label: '商品目录 v2' },
  {key:'sku',label:'SKU v3'},{key:'measurement',label:'效果授权'},{key:'arrive',label:'核验到站'},{key:'order',label:'订单回传'}
]

const langTabs: Array<{ key: LangKey; label: string }> = [
  { key: 'curl', label: 'cURL' },
  { key: 'node', label: 'Node.js' },
  { key: 'python', label: 'Python' }
]

function buildRequest(
  path: string,
  payload: Record<string, any>,
  keyEnvName: string,
  method: 'POST' | 'PUT' = 'POST'
): string {
  const url = `${apiBase.value}/${path}`
  const jsonText = JSON.stringify(payload)
  const s = siteKey.value

  if (lang.value === 'curl') {
    const nl = ' \\\n'
    return [
      `curl --fail-with-body -X ${method} "${url}"`,
      `  -H "X-Site: ${s}"`,
      `  -H "X-Key: $${keyEnvName}"`,
      `  -H "Content-Type: application/json"`,
      `  -d '${jsonText}'`
    ].join(nl)
  }

  if (lang.value === 'node') {
    return [
      `const res = await fetch('${url}', {`,
      `  method: '${method}',`,
      `  redirect: 'error',`,
      `  signal: AbortSignal.timeout(4000),`,
      `  headers: {`,
      `    'X-Site': '${s}',`,
      `    'X-Key': process.env.${keyEnvName},`,
      `    'Content-Type': 'application/json'`,
      `  },`,
      `  body: JSON.stringify(${JSON.stringify(payload, null, 2).replace(/\n/g, '\n  ')})`,
      `})`,
      `console.log(res.status, await res.text())`
    ].join('\n')
  }

  return [
    `import os, urllib.request as http`,
    `body = '${jsonText.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'.encode('utf-8')`,
    `req = http.Request(`,
    `    '${url}',`,
    `    data=body,`,
    `    method='${method}',`,
    `    headers={`,
    `        'X-Site': '${s}',`,
    `        'X-Key': os.environ['${keyEnvName}'],`,
    `        'Content-Type': 'application/json',`,
    `    },`,
    `)`,
    `print(http.urlopen(req, timeout=4).read().decode('utf-8'))`
  ].join('\n')
}

function buildVisitorSample(): string {
  const s = siteKey.value
  const consentsUrl = `${apiBase.value}/v3/consents`
  const behaviorsUrl = `${apiBase.value}/v3/behaviors`

  if (lang.value === 'curl') {
    const nl = ' \\\n'
    const step1 =
      `# 1. 查询状态取 scope（同意后带 scope 发 grant，再 challenge 经浏览器 probe/prove 得一次性 ticket）\n` +
      [
        `curl --fail-with-body -X POST "${consentsUrl}"`,
        `  -H "X-Site: ${s}"`,
        `  -H "X-Key: $ECO_LIVE_KEY"`,
        `  -H "Content-Type: application/json"`,
        `  -d '{"environment":"live","visitor":"<visitor-uuid>","action":"status"}'`
      ].join(nl)
    const step2 =
      `# 2. 携带一次性 ticket 上报站内浏览行为（occurred 为当前毫秒时间戳）\n` +
      `NOW_MS=$(date +%s)000\n` +
      [
        `curl --fail-with-body -X POST "${behaviorsUrl}"`,
        `  -H "X-Site: ${s}"`,
        `  -H "X-Key: $ECO_LIVE_KEY"`,
        `  -H "Content-Type: application/json"`,
        `  -d "{\\"environment\\":\\"live\\",\\"visitor\\":\\"<visitor-uuid>\\",\\"ticket\\":\\"<one-time-ticket>\\",\\"productId\\":101,\\"category\\":\\"audio\\",\\"type\\":\\"VIEW\\",\\"eventId\\":\\"<event-uuid>\\",\\"occurred\\":\${NOW_MS}}"`
      ].join(nl)
    return `${step1}\n\n${step2}`
  }

  if (lang.value === 'node') {
    return [
      `const post = (path, body) => fetch('${apiBase.value}/' + path, {`,
      `  method: 'POST',`,
      `  redirect: 'error',`,
      `  signal: AbortSignal.timeout(4000),`,
      `  headers: {`,
      `    'X-Site': '${s}',`,
      `    'X-Key': process.env.ECO_LIVE_KEY,`,
      `    'Content-Type': 'application/json'`,
      `  },`,
      `  body: JSON.stringify(body)`,
      `}).then(r => r.json())`,
      ``,
      `// 1. status 取 scope -> 同意后 grant(scope) -> challenge 经浏览器 probe/prove 得一次性 ticket`,
      `const state = await post('v3/consents', {`,
      `  environment: 'live',`,
      `  visitor: '<visitor-uuid>',`,
      `  action: 'status'`,
      `})`,
      `console.log('scope:', state.scope)`,
      ``,
      `// 2. 携带一次性 ticket 上报站内行为`,
      `const receipt = await post('v3/behaviors', {`,
      `  environment: 'live',`,
      `  visitor: '<visitor-uuid>',`,
      `  ticket: '<one-time-ticket>',`,
      `  productId: 101,`,
      `  category: 'audio',`,
      `  type: 'VIEW',`,
      `  eventId: crypto.randomUUID(),`,
      `  occurred: Date.now()`,
      `})`,
      `console.log(receipt)`
    ].join('\n')
  }

  return [
    `import json, os, time, uuid, urllib.request as http`,
    ``,
    `def post(path, payload):`,
    `    req = http.Request(`,
    `        f'${apiBase.value}/{path}',`,
    `        data=json.dumps(payload).encode('utf-8'),`,
    `        method='POST',`,
    `        headers={`,
    `            'X-Site': '${s}',`,
    `            'X-Key': os.environ['ECO_LIVE_KEY'],`,
    `            'Content-Type': 'application/json',`,
    `        },`,
    `    )`,
    `    return json.loads(http.urlopen(req, timeout=4).read().decode('utf-8'))`,
    ``,
    `# 1. status 取 scope -> 同意后 grant(scope) -> challenge 经浏览器 probe/prove 得一次性 ticket`,
    `state = post('v3/consents', {'environment': 'live', 'visitor': '<visitor-uuid>', 'action': 'status'})`,
    `print('scope:', state.get('scope'))`,
    ``,
    `# 2. 携带一次性 ticket 上报站内行为`,
    `receipt = post('v3/behaviors', {`,
    `    'environment': 'live',`,
    `    'visitor': '<visitor-uuid>',`,
    `    'ticket': '<one-time-ticket>',`,
    `    'productId': 101,`,
    `    'category': 'audio',`,
    `    'type': 'VIEW',`,
    `    'eventId': str(uuid.uuid4()),`,
    `    'occurred': int(time.time() * 1000),`,
    `})`,
    `print(receipt)`
  ].join('\n')
}

const codeSample = computed(() => {
  if (snippet.value === 'check-sandbox') {
    return buildRequest('v3/check', { environment: 'sandbox' }, 'ECO_SANDBOX_KEY', 'POST')
  }
  if (snippet.value === 'check-live') {
    return buildRequest('v3/check', { environment: 'live' }, 'ECO_LIVE_KEY', 'POST')
  }
  const item={environment:'live',sku:'Blue-101'}
  if(snippet.value==='sku')return buildRequest('v3/products',{...item,title:'蓝色耳机',category:'audio',revision:1,available:true,landing:memberOrigin.value+'/products/101'},'ECO_LIVE_KEY','POST')
  if(snippet.value==='measurement')return buildRequest('v3/measurement',{...item,action:'start',clickRef:'<ad_click_id>',sourceSite:'<from>'},'ECO_LIVE_KEY','POST')
  if(snippet.value==='arrive'||snippet.value==='order'){
    const order=snippet.value==='order'
    return buildRequest(order?'v3/orders':'v3/arrivals',{...item,clickRef:'<ad_click_id>',sourceSite:'<from>',consent:true,measurementReceipt:'<效果授权回执>',...(order?{order:'<64 位随机十六进制回执>',cents:18900}:{})},'ECO_LIVE_KEY','POST')
  }
  if (snippet.value === 'visitor') {
    return buildVisitorSample()
  }
  if (snippet.value === 'identity') {
    return buildRequest(
      'v3/identity',
      {
        environment: 'live',
        action: 'status',
        subject: '<64位小写十六进制站内随机引用>'
      },
      'ECO_LIVE_KEY',
      'POST'
    )
  }
  return buildRequest(
    'v2/products/101',
    {
      revision: 1,
      category: 'audio',
      title: '轻量降噪无线耳机',
      available: true,
      landing: `${memberOrigin.value}/products/101`
    },
    'ECO_LIVE_KEY',
    'PUT'
  )
})

const snippetNote = computed(() => {
  switch (snippet.value) {
    case 'check-sandbox':
      return '沙箱环境连通性自检，不传 slot；请将沙箱密钥保存在服务端环境变量 ECO_SANDBOX_KEY 中。'
    case 'check-live':
      return '正式环境联调核验，不传 slot；返回 200 后更新 checked_at，随后管理员才可审批开通合作广告权限。'
    case 'visitor':
      return '须带 environment=live：先调用 v3/consents(status) 获取 scope，经用户显式同意后发 grant，再发 challenge 并经浏览器 probe / prove 换取一次性 ticket，最后带 ticket、eventId 与当前毫秒时间 occurred 调用 v3/behaviors。'
    case 'identity':
      return '免输码账号关联走 v3/identity（须带 environment=live）：先由发布商调用 start 指定 source（来源商城），待商城侧用户确认授权后，调用 connect 传入 target、ticket 与 subject 完成关联。'
    case 'sku': return '正式联调后按站点隔离字符串编号，区分大小写。更新商品时递增 revision。'
    case 'measurement': return '先在投放复核中开通回传。点击有效时调用 start，让顾客在 2 分钟内打开返回的 url 并自行决定。后端用相同参数将 action 改为 status 获取 measurementReceipt，撤回时改为 revoke。'
    case 'arrive': case 'order': return '顾客同意效果统计后，后端携带 measurementReceipt 回传。自广告请求起 15 分钟内核验到站，订单还须在到站后 7 天内且授权有效时回传。金额用整数分，禁止上传买家信息。'
    case 'catalog-v2':
      return '商品目录同步沿用 v2 接口：使用 PUT /ads/api/v2/products/{id} 幂等更新商品信息与落地页，密钥仅限后端调用。'
  }
})

async function copyCode() {
  try {
    await navigator.clipboard.writeText(codeSample.value)
    copied.value = true
    emit('notify', '已复制无密钥接入示例')
    window.setTimeout(() => {
      copied.value = false
    }, 2200)
  } catch {
    emit('notify', '复制受限，请选中下方代码块手动复制', true)
  }
}
</script>

<template>
  <div class="commerce-access">
    <!-- 顶部机构摘要 -->
    <div class="ca-head">
      <div class="ca-title">
        <span class="ca-icon"><Store /></span>
        <div class="ca-meta">
          <h4>{{ member.name }}</h4>
          <p>
            <code>{{ member.site }}</code>
            <span class="sep">·</span>
            <span class="ca-origin">{{ member.origin }}</span>
          </p>
        </div>
      </div>
      <div class="ca-badges">
        <span :class="['pill', isActive ? 'ACTIVE' : 'FROZEN']">
          {{ isActive ? '账户正常' : '已冻结' }}
        </span>
        <span :class="['pill', isPrivacyEnabled ? 'APPROVED' : isLiveChecked ? 'PENDING' : 'PAUSED']">
          {{ isPrivacyEnabled ? '合作广告已开通' : isLiveChecked ? '已通过 live 联调' : '待 live 联调' }}
        </span>
      </div>
    </div>

    <!-- 冻结提醒 -->
    <div v-if="!isActive" class="ca-alert danger" role="alert">
      <AlertCircle />
      <span>该第三方电商当前已冻结，投放与联调接口暂不可用；请先恢复会员状态后再继续联调或开通合作广告。</span>
    </div>

    <!-- 三步接入进度 -->
    <section class="ca-steps" aria-label="第三方电商接入步骤与状态">
      <div v-for="st in stages" :key="st.step" :class="['ca-step', { done: st.done }]">
        <span class="ca-step-num">
          <CheckCircle2 v-if="st.done" />
          <template v-else>{{ st.step }}</template>
        </span>
        <div class="ca-step-body">
          <strong>{{ st.title }}</strong>
          <small>{{ st.detail }}</small>
        </div>
      </div>
    </section>

    <!-- 合作广告审批 / 停用控制区 -->
    <section class="ca-gate">
      <div class="ca-gate-head">
        <strong><ShieldCheck /> 合作广告权限（partner-privacy）</strong>
        <div class="ca-gate-ops">
          <button type="button" class="link" :disabled="syncing" @click="emit('refresh')">
            <RefreshCw :class="{ rotating: syncing }" />刷新联调状态
          </button>
          <button type="button" class="link" @click="emit('rotate')">
            <KeyRound />轮换凭证
          </button>
        </div>
      </div>

      <template v-if="isPrivacyEnabled">
        <div class="ca-alert warn">
          <AlertCircle />
          <div>
            <b>停用提示：</b>停用合作广告权限会立即关闭该电商站的跨站访客授权与行为通道，并将其从合作接收清单中移除；后续重新开通需要访客再次显式同意。
          </div>
        </div>
        <div class="ca-action-row">
          <template v-if="!confirmDisable">
            <button type="button" class="btn danger" :disabled="busy" @click="confirmDisable = true">
              停用合作广告
            </button>
          </template>
          <template v-else>
            <span class="ca-confirm-txt">确认立即停用 {{ member.name }} 的合作广告权限？</span>
            <button type="button" class="btn" :disabled="busy" @click="confirmDisable = false">取消</button>
            <button type="button" class="btn danger" :disabled="busy" @click="emit('toggle-privacy', false)">
              确认停用
            </button>
          </template>
        </div>
      </template>

      <template v-else-if="isLiveChecked">
        <p class="ca-gate-desc">
          已收到 live 联调核验记录（<code>{{ member.checked_at }}</code>）。开通前请确认该电商已上线隐私说明、访客同意及随时撤销入口；开通后仍需访客分别同意，原授权不包含新增站点。
        </p>
        <label class="ca-check">
          <input v-model="auditVerified" type="checkbox" />
          <span>已人工核验该电商隐私告知、访客同意与撤回机制，允许开通合作广告</span>
        </label>
        <button
          type="button"
          class="primary wide"
          :disabled="busy || !auditVerified || !isActive"
          @click="emit('toggle-privacy', true)"
        >
          <ShieldCheck /> 审批开通合作广告
        </button>
      </template>

      <template v-else>
        <div class="ca-alert info">
          <AlertCircle />
          <div>
            <b>等待 live 联调核准：</b>第三方电商需先在服务端用 live 密钥调用 <code>POST /ads/api/v3/check</code>（JSON 仅传 <code>{"environment":"live"}</code>，<b>不传 slot</b>）。核验通过并更新 <code>checked_at</code> 后，此处解锁「审批开通合作广告」。
          </div>
        </div>
        <button type="button" class="primary wide" disabled>
          需先完成 live 联调后再审批开通
        </button>
      </template>

      <small class="ca-rotate-note">
        密钥轮换提醒：轮换服务端凭证后旧密钥立即失效，且会重置 <code>checked_at</code>；需使用新密钥重新完成 live 联调并再次由管理员核准。
      </small>
    </section>

    <!-- 协议分工摘要 -->
    <section class="ca-proto" aria-label="接口协议分工">
      <div class="ca-proto-item">
        <b>联调检查（v3）</b>
        <code>POST /ads/api/v3/check</code>
        <small>头 X-Site / X-Key，传 environment（sandbox 或 live），不传 slot</small>
      </div>
      <div class="ca-proto-item">
        <b>商品目录（v2）</b>
        <code>PUT /ads/api/v2/products/101</code>
        <small>沿用 v2 商品写入接口，传 revision、category、title、available、landing</small>
      </div>
      <div class="ca-proto-item">
        <b>访客授权与行为（v3）</b>
        <code>v3/consents · v3/behaviors</code>
        <small>均带 environment=live；status 取 scope → grant → challenge 换一次性 ticket 再报 VIEW</small>
      </div>
      <div class="ca-proto-item">
        <b>免输码账号关联（v3）</b>
        <code>POST /ads/api/v3/identity</code>
        <small>发布商 start 指定 source，商城确认后 connect 传 target、ticket、subject</small>
      </div>
    </section>

    <!-- 无密钥可复制示例 -->
    <section class="ca-code-sec">
      <div class="ca-code-top">
        <strong><Code2 /> 无密钥接入示例</strong>
        <div class="segment" role="tablist" aria-label="示例代码语言">
          <button
            v-for="item in langTabs"
            :key="item.key"
            type="button"
            :aria-pressed="lang === item.key"
            @click="lang = item.key; copied = false"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <div class="ca-chips" role="tablist" aria-label="示例接口场景">
        <button
          v-for="item in snippetTabs"
          :key="item.key"
          type="button"
          :class="['ca-chip', { active: snippet === item.key }]"
          :aria-pressed="snippet === item.key"
          @click="snippet = item.key; copied = false"
        >
          {{ item.label }}
        </button>
      </div>

      <p class="ca-snip-note">{{ snippetNote }}</p>
      <pre class="ca-pre" tabindex="0">{{ codeSample }}</pre>

      <div class="ca-copy-row">
        <button type="button" class="btn" @click="copyCode">
          <Check v-if="copied" />
          <Copy v-else />
          {{ copied ? '已复制无密钥示例' : '复制无密钥示例' }}
        </button>
        <small>示例仅使用环境变量占位符，不含真实密钥，切勿将密钥写入网页前端。</small>
      </div>
    </section>
  </div>
</template>

<style scoped>
.commerce-access {
  display: grid;
  gap: 14px;
  min-width: 0;
  color: var(--ink);
}
.ca-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface-subtle);
  border: 1px solid var(--line);
}
.ca-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}
.ca-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--blue-soft);
  color: var(--blue);
  display: grid;
  place-items: center;
  flex: none;
}
.ca-meta {
  min-width: 0;
}
.ca-meta h4 {
  font-size: 15px;
  font-weight: 700;
  overflow-wrap: anywhere;
}
.ca-meta p {
  margin-top: 3px;
  font-size: 12.5px;
  color: var(--sub);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  overflow-wrap: anywhere;
}
.ca-meta code,
.ca-gate code,
.ca-proto code {
  font-family: var(--mono);
  font-size: 12px;
  background: #fff;
  border: 1px solid var(--line);
  padding: 1px 6px;
  border-radius: 5px;
  color: var(--blue);
  word-break: break-all;
}
.ca-origin {
  font-family: var(--mono);
  font-size: 12px;
  word-break: break-all;
}
.ca-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ca-steps {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.ca-step {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 11px 12px;
  border-radius: 11px;
  border: 1px solid var(--line);
  background: #fff;
  min-width: 0;
}
.ca-step.done {
  border-color: var(--emerald-border);
  background: #f4fcf8;
}
.ca-step-num {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--surface-muted);
  color: var(--sub);
  font-size: 12px;
  font-weight: 700;
  display: grid;
  place-items: center;
  flex: none;
}
.ca-step.done .ca-step-num {
  background: var(--emerald-soft);
  color: var(--emerald);
}
.ca-step-body {
  display: grid;
  gap: 3px;
  min-width: 0;
}
.ca-step-body strong {
  font-size: 13px;
  line-height: 1.35;
}
.ca-step-body small {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--sub);
  overflow-wrap: anywhere;
}

.ca-gate {
  display: grid;
  gap: 11px;
  padding: 14px;
  border-radius: 12px;
  background: var(--surface-subtle);
  border: 1px solid var(--line);
  min-width: 0;
}
.ca-gate-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.ca-gate-head strong {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
}
.ca-gate-ops {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.ca-gate-desc {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
}
.ca-check {
  display: flex !important;
  flex-direction: row !important;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  color: var(--ink);
  margin: 0 !important;
  cursor: pointer;
}
.ca-check input {
  width: 17px !important;
  height: 17px;
  margin: 2px 0 0 !important;
  accent-color: var(--blue);
  flex: none;
}
.ca-alert {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: 10px;
  font-size: 12.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.ca-alert svg {
  margin-top: 2px;
}
.ca-alert.info {
  background: var(--blue-soft);
  border: 1px solid var(--blue-border);
  color: #1c3a94;
}
.ca-alert.warn {
  background: var(--amber-soft);
  border: 1px solid var(--amber-border);
  color: #8a4208;
}
.ca-alert.danger {
  background: var(--crimson-soft);
  border: 1px solid var(--crimson-border);
  color: var(--crimson);
}
.ca-action-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ca-confirm-txt {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--crimson);
  margin-right: auto;
}
.ca-rotate-note {
  font-size: 12px;
  line-height: 1.55;
  color: var(--sub);
}

.ca-proto {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}
.ca-proto-item {
  display: grid;
  gap: 4px;
  padding: 10px 11px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--line);
  min-width: 0;
}
.ca-proto-item b {
  font-size: 12.5px;
}
.ca-proto-item small {
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--sub);
}

.ca-code-sec {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.ca-code-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.ca-code-top strong {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
}
.ca-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ca-chip {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--line-strong);
  background: #fff;
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.ca-chip.active,
.ca-chip:hover {
  border-color: var(--blue);
  background: var(--blue-soft);
  color: var(--blue);
}
.ca-snip-note {
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--sub);
}
.ca-pre {
  margin: 0;
  padding: 13px 14px;
  border-radius: 10px;
  background: #121f38;
  color: #dcf2ff;
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.65;
  max-width: 100%;
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
.ca-copy-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.ca-copy-row small {
  font-size: 12px;
  color: var(--sub);
  flex: 1;
  min-width: 180px;
}

@media (max-width: 600px) {
  .ca-steps,
  .ca-proto {
    grid-template-columns: minmax(0, 1fr);
  }
  .ca-head,
  .ca-gate {
    padding: 12px;
  }
  .ca-title {
    flex: 1 1 100%;
    align-items: flex-start;
  }
  .ca-badges {
    width: 100%;
    padding-left: 48px;
  }
  .ca-meta .sep {
    display: none;
  }
  .ca-meta .ca-origin {
    flex-basis: 100%;
    overflow-wrap: anywhere;
    word-break: normal;
  }
  .ca-code-top .segment {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .ca-copy-row .btn {
    width: 100%;
  }
}
</style>
