<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CHANNEL_LABELS, newsApi } from '../api/client'
import {
  EDITORIAL_STATUS_LABELS,
  LOG_ACTION_LABELS,
  editorialApi,
  parsePreviewBlocks,
  type EditorialStatus,
  type EditorialSubmission,
  type ReviewCounts
} from '../api/editorial'
import NewsIcon from '../components/NewsIcon.vue'
import { newsSession, notify, refreshHistorySummary } from '../stores/session'

const rejectPresets = [
  '导语与标题不够聚焦，请补充核心事实或实测数据',
  '正文结构建议分节展开，补充具体使用体验细节',
  '所选封面与频道主题契合度不足，请更换更贴切封面',
  '请核对表述客观性并修正错别字后重新送审'
]

const tab = ref<'review' | 'legacy'>('review')
const filterStatus = ref<'ALL' | 'PENDING' | 'REJECTED' | 'PUBLISHED' | 'WITHDRAWN'>('PENDING')

// 新版来稿审核状态
const reviewLoading = ref(false)
const reviewBusy = ref(false)
const reviewErr = ref('')
const submissions = ref<EditorialSubmission[]>([])
const counts = ref<ReviewCounts>({ pending: 0, rejected: 0, published: 0, withdrawn: 0 })
const search=ref(''),oldest=ref(false),channel=ref('all')
const matches=computed(()=>{
 const q=search.value.trim().toLowerCase()
 const list=submissions.value.filter(s=>(channel.value==='all'||s.channel===channel.value)&&[s.title,s.authorName,'#'+s.id].join(' ').toLowerCase().includes(q))
 if(oldest.value)list.sort((a,b)=>String(a.submittedAt).localeCompare(String(b.submittedAt)))
 return list
})
let loadId=0,detailId=0
const selectedId = ref<number>(0)
const selectedDetail = ref<EditorialSubmission | null>(null)
const reason = ref('')

// 旧版全站已发布文章撤稿/恢复（完整兼容）
const legacyItems = ref<Awaited<ReturnType<typeof newsApi.editor>>['items']>([])
const legacyBusy = ref(false)
const confirmId = ref(0)
const legacyErr = ref('')
const legacyQuery = ref('')

const isEditor = computed(() => newsSession.me.role === 'EDITOR')

const selected = computed<EditorialSubmission | null>(() => {
  if (selectedDetail.value && selectedDetail.value.id === selectedId.value) {
    return selectedDetail.value
  }
  return matches.value.find((s) => s.id === selectedId.value) || matches.value[0] || null
})

const isSelfSubmission = computed(() =>
  Boolean(selected.value && newsSession.me.id > 0 && selected.value.authorId === newsSession.me.id)
)

const previewBlocks = computed(() => parsePreviewBlocks(selected.value?.content || ''))

const filteredLegacy = computed(() => {
  const q = legacyQuery.value.trim().toLowerCase()
  if (!q) return legacyItems.value
  return legacyItems.value.filter(
    (a) => a.title.toLowerCase().includes(q) || String(a.id).includes(q) || (CHANNEL_LABELS[a.channel] || '').includes(q)
  )
})

async function loadDetail(id: number) {
  const v=++detailId
  if (!id) {
    selectedDetail.value = null
    return
  }
  try {
    const { item } = await editorialApi.getDetail(id)
    if (v===detailId && selectedId.value === id && item.version>=(selectedDetail.value?.version||0)) {
      selectedDetail.value = item
    }
  } catch {
    // fallback to list snapshot
  }
}

async function selectRow(item: EditorialSubmission) {
  if(reviewBusy.value||reviewLoading.value)return
  selectedId.value = item.id
  reason.value = ''
  reviewErr.value = ''
  selectedDetail.value = item
  await loadDetail(item.id)
}

watch([search,oldest,channel],()=>{
 if(!matches.value.length){selectedId.value=0;selectedDetail.value=null;reason.value='';return}
 if(!matches.value.some(x=>x.id===selectedId.value))void selectRow(matches.value[0])
})
async function loadReview(keepId = 0) {
  const v=++loadId
  if (!isEditor.value) return
  reviewLoading.value = true
  reviewErr.value = ''
  try {
    const res = await editorialApi.listReview(filterStatus.value)
    if(v!==loadId)return
    submissions.value = Array.isArray(res.items) ? res.items : []
    counts.value = res.counts || { pending: 0, rejected: 0, published: 0, withdrawn: 0 }
    const next =
      (keepId ? matches.value.find((x) => x.id === keepId) : null) ||
      matches.value.find((x) => x.id === selectedId.value) ||
      matches.value[0] ||
      null
    if(next?.id!==selectedId.value)reason.value=''
    if (next) {
      selectedId.value = next.id
      selectedDetail.value = next
      await loadDetail(next.id)
    } else {
      selectedId.value = 0
      selectedDetail.value = null
    }
  } catch (e: any) {
    if(v===loadId)reviewErr.value = e.message || '加载待审稿件失败'
  } finally {
    if(v===loadId)reviewLoading.value = false
  }
}

async function decide(action: 'approve' | 'reject' | 'withdraw' | 'restore') {
  const item = selected.value
  if (!item || reviewBusy.value) return
  reviewErr.value = ''
  if (action === 'reject' && reason.value.trim().length < 2) {
    reviewErr.value = '退回修改请填写具体理由，方便作者针对性修改'
    return
  }
  reviewBusy.value = true
  try {
    const res = await editorialApi.decide({
      id: item.id,
      version: item.version,
      action,
      reason: reason.value.trim()
    })
    const labelMap: Record<string, string> = {
      approve: '稿件已审批并公开发布至潮汐资讯',
      reject: '已退回作者修改',
      withdraw: '已撤回该线上报道',
      restore: '已恢复公开发布'
    }
    notify(labelMap[action], 'success')
    reason.value = ''
    selectedDetail.value = res.item
    await Promise.all([loadReview(item.id), loadLegacy(), refreshHistorySummary()])
  } catch (e: any) {
    reviewErr.value = e.message || '审核操作失败'
    if (e.status === 409) {
      await loadReview(item.id)
    }
  } finally {
    reviewBusy.value = false
  }
}

async function loadLegacy(data?: { id: number; withdrawn: boolean }) {
  if (!isEditor.value) return
  legacyErr.value = ''
  legacyBusy.value = true
  try {
    legacyItems.value = (await newsApi.editor(data)).items
    confirmId.value = 0
    if (data) {
      notify(data.withdrawn ? '报道已撤回' : '报道已恢复', 'success')
      await Promise.all([refreshHistorySummary(), loadReview(selectedId.value)])
    }
  } catch (e: any) {
    legacyErr.value = e.message || '操作失败'
  } finally {
    legacyBusy.value = false
  }
}

function statusBadgeClass(st: EditorialStatus): string {
  return `st-${st.toLowerCase()}`
}

watch(
  () => [newsSession.me.id, newsSession.me.role],
  ([, role]) => {
    loadId++;detailId++;search.value=reason.value='';channel.value='all'
    submissions.value = []
    legacyItems.value = []
    selectedId.value = 0
    selectedDetail.value = null
    if (role === 'EDITOR') {
      loadReview()
      loadLegacy()
    }
  },
  { immediate: true }
)

watch(filterStatus, () => {
  if (isEditor.value) loadReview()
})
</script>

<template>
  <section class="container desk">
    <div class="desk-head">
      <div>
        <span class="kicker">TIDE EDITORIAL DESK · 编辑部工作台</span>
        <h1>稿件管理与审稿台</h1>
        <p>核对来稿内容，填写退回意见或批准发布。本人投稿需交由其他编辑处理。</p>
      </div>
      <div v-if="isEditor" class="desk-tabs" role="tablist" aria-label="编辑工作台视图">
        <button
          type="button"
          data-testid="editor-tab-review"
          :class="['tab-btn', { active: tab === 'review' }]"
          :aria-pressed="tab === 'review'"
          @click="tab = 'review'"
        >
          <span>来稿审核</span>
          <b v-if="counts.pending > 0" class="tab-badge">{{ counts.pending }}</b>
        </button>
        <button
          type="button"
          data-testid="editor-tab-legacy"
          :class="['tab-btn', { active: tab === 'legacy' }]"
          :aria-pressed="tab === 'legacy'"
          @click="tab = 'legacy'"
        >
          <span>全站已发管理</span>
        </button>
      </div>
    </div>

    <div v-if="!isEditor" class="card guard-card">
      <NewsIcon name="lock" :size="26" />
      <h2>仅供本报编辑使用</h2>
      <p>当前账号不具备编辑部审核权限。如果你希望发表原创报道，欢迎前往投稿工作台创作与送审。</p>
      <div class="guard-acts">
        <router-link to="/contribute" class="btn btn-primary btn-sm">前往投稿工作台</router-link>
        <button v-if="newsSession.me.id <= 0" type="button" class="btn btn-outline btn-sm" @click="newsSession.authOpen = true">
          切换编辑账号登录
        </button>
      </div>
    </div>

    <!-- Tab 1: 来稿审核工作台 -->
    <template v-else-if="tab === 'review'">
      <div class="filter-bar">
        <div class="filter-chips" role="tablist" aria-label="按审核状态筛选">
          <button
            v-for="opt in ([
              ['PENDING', '待审核', counts.pending],
              ['REJECTED', '已退回', counts.rejected],
              ['PUBLISHED', '已发布', counts.published],
              ['WITHDRAWN', '已撤回', counts.withdrawn],
              ['ALL', '全部来稿', counts.pending + counts.rejected + counts.published + counts.withdrawn]
            ] as const)"
            :key="opt[0]"
            type="button"
            :class="['f-chip', { active: filterStatus === opt[0] }]"
            :aria-pressed="filterStatus === opt[0]"
            @click="filterStatus = opt[0]"
          >
            <span>{{ opt[1] }}</span>
            <small>{{ opt[2] }}</small>
          </button>
        </div>
        <button type="button" class="btn btn-outline btn-sm" :disabled="reviewLoading" @click="loadReview(selectedId)">
          <NewsIcon name="refresh" :size="13" /> 刷新队列
        </button>
      </div>

      <div class="desk-filter" :inert="reviewBusy">
        <input v-model="search" aria-label="查找来稿" placeholder="搜标题、作者或稿件编号" @keydown.esc="search=''"/>
        <select v-model="channel" aria-label="审稿频道"><option value="all">全部频道</option><option v-for="(label,key) in CHANNEL_LABELS" :key="key" :value="key">{{label}}</option></select>
        <button class="btn btn-outline btn-sm" :aria-pressed="oldest" @click="oldest=!oldest">{{oldest?'先审早期来稿':'默认排序'}}</button>
        <small>{{matches.length}} 篇</small>
        <button v-if="search||channel!=='all'||oldest" class="btn btn-sm" @click="search='';channel='all';oldest=false">清除筛选</button>
      </div>
      <p v-if="reviewErr" class="err-box" role="alert">
        <NewsIcon name="alert" :size="15" />
        <span>{{ reviewErr }}</span>
      </p>

      <div v-if="reviewLoading && submissions.length === 0" class="card empty-pane">正在加载来稿审核队列…</div>
      <div v-else-if="matches.length === 0" class="card empty-pane">
        <NewsIcon name="check" :size="26" />
        <h3>{{ submissions.length ? '未找到匹配来稿' : filterStatus === 'PENDING' ? '当前暂无待审核来稿' : '该筛选下暂无稿件' }}</h3>
        <p>读者在「投稿工作台」提交的新稿件会自动进入此处等待编辑部核验。</p>
      </div>

      <div v-else class="review-split">
        <!-- 左侧来稿列表 -->
        <aside class="card queue-col" aria-label="待审与历史来稿">
          <button
            v-for="s in matches"
            :key="s.id"
            type="button"
            :data-testid="`review-item-${s.id}`"
            :class="['q-card', { active: selected?.id === s.id }]"
            @click="selectRow(s)"
          >
            <div class="q-top">
              <span :class="['ed-pill', statusBadgeClass(s.status)]">{{ EDITORIAL_STATUS_LABELS[s.status] }}</span>
              <span class="q-ch">{{ CHANNEL_LABELS[s.channel] || s.channel }}</span>
              <span class="q-ver">v{{ s.version }}</span>
            </div>
            <strong class="q-title">{{ s.title }}</strong>
            <div class="q-foot">
              <span>作者：{{ s.authorName }}</span>
              <span>{{ (s.submittedAt || s.updatedAt || '').slice(0, 16) }}</span>
            </div>
          </button>
        </aside>

        <!-- 右侧全文预览与审批操作区 -->
        <section v-if="selected" class="card detail-col">
          <div class="det-head">
            <div class="det-badges">
              <span :class="['ed-pill', statusBadgeClass(selected.status)]">
                {{ EDITORIAL_STATUS_LABELS[selected.status] }}
              </span>
              <span class="det-meta-tag">{{ CHANNEL_LABELS[selected.channel] || selected.channel }}</span>
              <span class="det-meta-tag">编号 #{{ selected.id }} · v{{ selected.version }}</span>
            </div>
            <router-link
              v-if="selected.articleId && selected.status === 'PUBLISHED'"
              :to="`/article/${selected.articleId}`"
              class="btn btn-outline btn-sm"
            >
              查看线上正文 →
            </router-link>
          </div>

          <h2 class="det-title">{{ selected.title }}</h2>
          <p class="det-summary">{{ selected.summary }}</p>

          <div class="det-byline">
            <span><strong>作者：</strong>{{ selected.authorName }}</span>
            <span><strong>来源：</strong>{{ selected.sourceName }}</span>
            <span><strong>约 {{ selected.readMinutes }} 分钟阅读</strong></span>
            <span v-if="selected.submittedAt">送审于 {{ selected.submittedAt.slice(0, 16) }}</span>
          </div>

          <figure class="det-cover">
            <img :src="selected.coverImage" :alt="selected.title" />
          </figure>

          <div class="det-body">
            <template v-for="(blk, idx) in previewBlocks" :key="idx">
              <h3 v-if="blk.kind === 'h2'" class="b-h2">{{ blk.lines.join(' ') }}</h3>
              <h4 v-else-if="blk.kind === 'h3'" class="b-h3">{{ blk.lines.join(' ') }}</h4>
              <blockquote v-else-if="blk.kind === 'quote'">
                <p v-for="(line, li) in blk.lines" :key="li">{{ line }}</p>
              </blockquote>
              <p v-else>
                <template v-for="(line, li) in blk.lines" :key="li">
                  {{ line }}<br v-if="li + 1 < blk.lines.length" />
                </template>
              </p>
            </template>
          </div>

          <div v-if="selected.tagList && selected.tagList.length > 0" class="det-tags">
            <span v-for="t in selected.tagList" :key="t"># {{ t }}</span>
          </div>

          <!-- 审核操作面板 -->
          <div class="decision-box">
            <h3>编辑部处理</h3>

            <div v-if="isSelfSubmission && selected.status === 'PENDING'" class="self-guard" role="alert">
              <NewsIcon name="shield" :size="16" />
              <span>严禁自审：该稿件由当前登录账号提交，系统已禁用审批与退回操作，请由其他编辑处理。</span>
            </div>

            <template v-if="selected.status === 'PENDING'">
              <div class="preset-row" aria-label="常用退回理由">
                <button
                  v-for="txt in rejectPresets"
                  :key="txt"
                  type="button"
                  class="preset-chip"
                  @click="reason = txt"
                >
                  {{ txt }}
                </button>
              </div>
              <label class="reason-field">
                <span>处理意见 / 退回理由 <small>（退回修改时必填）</small></span>
                <textarea
                  id="review-reason"
                  v-model="reason"
                  data-testid="review-reason"
                  rows="2"
                  maxlength="260"
                  placeholder="填写退回修改意见，或选填审批备注…"
                ></textarea>
              </label>
              <div class="dec-acts">
                <button
                  type="button"
                  data-testid="review-approve"
                  class="btn btn-primary"
                  :disabled="reviewBusy || isSelfSubmission"
                  @click="decide('approve')"
                >
                  <NewsIcon name="check" :size="15" /> 审批并发布
                </button>
                <button
                  type="button"
                  data-testid="review-reject"
                  class="btn btn-crimson"
                  :disabled="reviewBusy || isSelfSubmission"
                  @click="decide('reject')"
                >
                  退回修改
                </button>
              </div>
            </template>

            <template v-else-if="selected.status === 'PUBLISHED'">
              <p class="dec-note">
                该稿件已发布为正式报道 #{{ selected.articleId }}。撤回后读者将无法打开正文，收藏与历史自动同步失效状态。
              </p>
              <label class="reason-field">
                <span>撤稿说明 <small>（选填）</small></span>
                <input v-model="reason" maxlength="260" placeholder="例如：数据待复核，临时撤回" />
              </label>
              <div class="dec-acts">
                <button
                  type="button"
                  data-testid="review-withdraw"
                  class="btn btn-crimson"
                  :disabled="reviewBusy"
                  @click="decide('withdraw')"
                >
                  撤回稿件
                </button>
              </div>
            </template>

            <template v-else-if="selected.status === 'WITHDRAWN'">
              <p class="dec-note">
                当前稿件已撤回（{{ selected.reviewNote || '已下架' }}），确认无误后可一键恢复公开可读。
              </p>
              <div class="dec-acts">
                <button
                  type="button"
                  data-testid="review-restore"
                  class="btn btn-primary"
                  :disabled="reviewBusy"
                  @click="decide('restore')"
                >
                  恢复发布
                </button>
              </div>
            </template>

            <p v-else-if="selected.status === 'REJECTED'" class="dec-note">
              已退回作者修改：{{ selected.reviewNote }}。待作者修订重提后将重新回到「待审核」队列。
            </p>
          </div>

          <!-- 审核操作日志 -->
          <div v-if="selected.logs && selected.logs.length > 0" class="log-box">
            <h4>流转记录</h4>
            <ul>
              <li v-for="lg in selected.logs" :key="lg.id">
                <span class="lg-act">{{ LOG_ACTION_LABELS[lg.action] || lg.action }} · v{{ lg.version }}</span>
                <span class="lg-note">{{ lg.note }}</span>
                <time>{{ lg.createdAt?.slice(0, 16) }}</time>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </template>

    <!-- Tab 2: 旧版全站已发布报道撤稿 / 恢复（兼容全部种子与新发布报道） -->
    <template v-else>
      <div class="card legacy-pane">
        <div class="legacy-top">
          <div>
            <p>撤回后，读者将无法打开正文，阅读历史仅保留失效提示；恢复后重新进入公开列表与收藏夹。</p>
          </div>
          <input
            v-model="legacyQuery"
            type="search"
            class="legacy-search"
            aria-label="筛选全站报道"
            placeholder="筛选标题、频道或编号…"
          />
        </div>
        <p v-if="legacyErr" class="err-box" role="alert">
          <span>{{ legacyErr }}</span>
          <button type="button" class="btn btn-outline btn-sm" @click="loadLegacy()">重试</button>
        </p>
        <article v-for="a in filteredLegacy" :key="a.id" class="legacy-row">
          <span :class="['ed-pill', a.withdrawn ? 'st-withdrawn' : 'st-published']">
            {{ CHANNEL_LABELS[a.channel] || a.channel }} · {{ a.withdrawn ? '已撤回' : '已发布' }}
          </span>
          <b>{{ a.title }}</b>
          <div v-if="confirmId === a.id" class="legacy-confirm">
            <button type="button" class="btn btn-outline btn-sm" @click="confirmId = 0">取消</button>
            <button
              type="button"
              class="btn btn-crimson btn-sm"
              :disabled="legacyBusy"
              @click="loadLegacy({ id: a.id, withdrawn: !a.withdrawn })"
            >
              {{ a.withdrawn ? '确认恢复' : '确认撤回' }}
            </button>
          </div>
          <button v-else type="button" class="btn btn-outline btn-sm" :disabled="legacyBusy" @click="confirmId = a.id">
            {{ a.withdrawn ? '恢复' : '撤稿' }}
          </button>
        </article>
      </div>
    </template>
  </section>
</template>

<style scoped>
.desk-filter{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin:12px 0 20px;color:var(--ink-3)}
.desk-filter input,.desk-filter select{padding:10px 12px;font-size:14px;background:var(--surface,#fff);border-radius:10px;border:1px solid #dedede;min-width:0;color:var(--ink)}
.desk-filter input{flex:1 1 235px}.desk-filter button[aria-pressed=true]{border-color:currentColor;color:#972320}

.desk {
  padding-top: 24px;
  padding-bottom: 40px;
}
.desk-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 18px;
}
.kicker {
  display: inline-block;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: var(--crimson);
  margin-bottom: 6px;
}
.desk-head h1 {
  font-family: var(--serif);
  font-size: clamp(22px, 2.4vw, 30px);
  line-height: 1.25;
}
.desk-head p {
  margin-top: 6px;
  font-size: 13.5px;
  color: var(--ink-2);
}

.desk-tabs {
  display: inline-flex;
  background: var(--surface-soft);
  padding: 4px;
  border-radius: 10px;
  gap: 4px;
}
.tab-btn {
  border: none;
  background: transparent;
  padding: 7px 14px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-2);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tab-btn.active {
  background: #fff;
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}
.tab-badge {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--crimson);
  color: #fff;
  font-size: 11px;
  display: inline-grid;
  place-items: center;
}

.guard-card,
.empty-pane {
  padding: 52px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--ink-2);
}
.guard-card h2,
.empty-pane h3 {
  font-family: var(--serif);
  color: var(--ink);
}
.guard-acts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 4px;
}

.filter-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.filter-chips {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.f-chip {
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink-2);
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.f-chip small { font-size: 11px; opacity: 0.72; }
.f-chip.active { background: var(--crimson); color: #fff; border-color: var(--crimson); }

.err-box {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 10px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 14px;
}

.review-split {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
.queue-col {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 760px;
  overflow-y: auto;
  min-width: 0;
}
.q-card {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fff;
  padding: 11px 12px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: border-color 0.15s, background-color 0.15s;
}
.q-card:hover { border-color: var(--border-strong); background: var(--paper); }
.q-card.active { border-color: var(--crimson); background: #fff6f5; }
.q-top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.q-ch { font-size: 11.5px; color: var(--ink-2); font-weight: 600; }
.q-ver { margin-left: auto; font-size: 11px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
.q-title {
  font-size: 14px;
  line-height: 1.4;
  color: var(--ink);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}
.q-foot {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: var(--ink-3);
}

.ed-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}
.st-draft { background: #f1f5f9; color: #475569; }
.st-pending { background: #fef3c7; color: #92400e; }
.st-rejected { background: #fee2e2; color: #b91c1c; }
.st-published { background: #dcfce7; color: #166534; }
.st-withdrawn { background: #e2e8f0; color: #475569; }

.detail-col {
  padding: 22px 26px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.det-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.det-badges { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.det-meta-tag { font-size: 12px; color: var(--ink-3); }
.det-title {
  font-family: var(--serif);
  font-size: clamp(20px, 2.3vw, 28px);
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.det-summary {
  padding: 12px 15px;
  border-left: 3px solid var(--crimson);
  background: #f6f7f9;
  font-size: 14.5px;
  line-height: 1.75;
  color: var(--ink-2);
}
.det-byline {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 13px;
  color: var(--ink-3);
}
.det-byline strong { color: var(--ink); }
.det-cover {
  border-radius: 10px;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  max-height: 360px;
  background: var(--surface-soft);
}
.det-cover img { width: 100%; height: 100%; object-fit: cover; }
.det-body {
  font-size: 15.5px;
  line-height: 1.9;
  color: #242429;
  overflow-wrap: anywhere;
}
.det-body p { margin-bottom: 1em; }
.det-body .b-h2 {
  font-family: var(--serif);
  font-size: 1.22em;
  margin: 1.4em 0 0.55em;
  padding-left: 10px;
  border-left: 3px solid var(--crimson);
}
.det-body .b-h3 { font-size: 1.08em; margin: 1.1em 0 0.45em; }
.det-body blockquote {
  margin: 1em 0;
  padding: 10px 14px;
  border-left: 3px solid #cbd5e1;
  background: #f8f9fb;
  color: var(--ink-2);
}
.det-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.det-tags span { font-size: 12px; padding: 3px 9px; border-radius: 6px; background: var(--surface-soft); color: var(--ink-2); }

.decision-box {
  margin-top: 4px;
  padding: 16px;
  border-radius: 12px;
  background: var(--paper);
  border: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.decision-box h3 { font-family: var(--serif); font-size: 16px; }
.self-guard {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 9px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
  font-size: 13px;
  font-weight: 600;
}
.preset-row { display: flex; flex-wrap: wrap; gap: 6px; }
.preset-chip {
  border: 1px solid var(--border-strong);
  background: #fff;
  color: var(--ink-2);
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  cursor: pointer;
}
.preset-chip:hover { border-color: var(--crimson); color: var(--crimson); }
.reason-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.reason-field > span { font-size: 13px; font-weight: 600; }
.reason-field small { font-weight: 400; color: var(--ink-3); }
.reason-field input,
.reason-field textarea {
  width: 100%;
  padding: 9px 11px;
  border-radius: 9px;
  border: 1px solid var(--border-strong);
  background: #fff;
  font-size: 14px;
  font-family: inherit;
}
.dec-acts {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.dec-note { font-size: 13px; color: var(--ink-2); line-height: 1.6; }

.log-box {
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.log-box h4 { font-size: 13px; color: var(--ink-2); margin-bottom: 8px; }
.log-box ul {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.log-box li {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--ink-2);
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--surface-soft);
}
.lg-act { font-weight: 700; color: var(--ink); }
.lg-note { flex: 1; min-width: 120px; }
.log-box time { color: var(--ink-3); font-variant-numeric: tabular-nums; }

/* Legacy withdraw/restore panel */
.legacy-pane {
  padding: 18px 20px;
}
.legacy-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.legacy-top p { font-size: 13px; color: var(--ink-2); }
.legacy-search {
  padding: 7px 12px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  font-size: 13px;
  min-width: 210px;
}
.legacy-row {
  display: flex;
  gap: 14px;
  align-items: center;
  padding: 16px 0;
  border-top: 1px solid var(--border);
}
.legacy-row b { flex: 1; font-size: 15.5px; min-width: 0; overflow-wrap: anywhere; }
.legacy-confirm { display: flex; gap: 8px; }

@media (max-width: 980px) {
  .review-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .queue-col {
    max-height: 260px;
  }
}

@media (max-width: 650px) {
  .desk { padding-top: 16px; }
  .detail-col { padding: 15px 14px; }
  .legacy-pane { padding: 14px; }
  .legacy-search { width: 100%; min-width: 0; }
  .legacy-row { flex-wrap: wrap; justify-content: space-between; }
  .legacy-row b { order: 3; flex-basis: 100%; }
  .dec-acts .btn { flex: 1; justify-content: center; }
  .reason-field input,
  .reason-field textarea { font-size: 15px; }
}
</style>
