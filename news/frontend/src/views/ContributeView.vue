<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { CHANNEL_LABELS } from '../api/client'
import {
  EDITORIAL_STATUS_LABELS,
  editorialApi,
  estimateMinutes,
  parsePreviewBlocks,
  type CoverPreset,
  type EditorialStatus,
  type EditorialSubmission
} from '../api/editorial'
import NewsIcon from '../components/NewsIcon.vue'
import { newsSession, notify } from '../stores/session'

type ChannelKey = 'sports' | 'audio' | 'camera' | 'outdoor'

const channels: Array<{ key: ChannelKey; label: string }> = [
  { key: 'sports', label: '运动竞速' },
  { key: 'audio', label: '声学科技' },
  { key: 'camera', label: '影像视觉' },
  { key: 'outdoor', label: '山野户外' }
]

const fallbackCovers: CoverPreset[] = [
  { url: '/news/images/news-sports.jpg', label: '运动赛道特写', channel: 'sports' },
  { url: '/news/images/prod-1-shoe.jpg', label: '竞速碳板跑鞋', channel: 'sports' },
  { url: '/news/images/news-audio.jpg', label: '声学听音空间', channel: 'audio' },
  { url: '/news/images/prod-2-headphone.jpg', label: '旗舰头戴降噪', channel: 'audio' },
  { url: '/news/images/news-camera.jpg', label: '雨夜街头影像', channel: 'camera' },
  { url: '/news/images/prod-3-camera.jpg', label: '全画幅微单机身', channel: 'camera' },
  { url: '/news/images/news-outdoor.jpg', label: '高海拔山野营地', channel: 'outdoor' },
  { url: '/news/images/prod-4-tent.jpg', label: '轻量化徒步帐篷', channel: 'outdoor' }
]

const loading = ref(false)
const busy = ref(false)
const err = ref('')
const items = ref<EditorialSubmission[]>([])
const covers = ref<CoverPreset[]>(fallbackCovers)
const filterStatus = ref<'ALL' | EditorialStatus>('ALL')
const mode = ref<'edit' | 'preview'>('edit')

const editingId = ref<number>(0)
const editingVersion = ref<number>(0)
const editingStatus = ref<EditorialStatus>('DRAFT')
const editingReviewNote = ref('')
const editingReviewerName = ref('')
const editingArticleId = ref<number | null>(null)

const channel = ref<ChannelKey>('sports')
const title = ref('')
const summary = ref('')
const content = ref('')
const coverImage = ref('/news/images/news-sports.jpg')
const tags = ref('')
const sourceName = ref('读者来稿')
const contentEl = ref<HTMLTextAreaElement | null>(null)

const isEditable = computed(() => editingId.value === 0 || editingStatus.value === 'DRAFT' || editingStatus.value === 'REJECTED')
const canDelete = computed(() => editingId.value > 0 && (editingStatus.value === 'DRAFT' || editingStatus.value === 'REJECTED'))

const filteredItems = computed(() =>
  filterStatus.value === 'ALL' ? items.value : items.value.filter((it) => it.status === filterStatus.value)
)

const orderedCovers = computed(() => {
  const same = covers.value.filter((c) => c.channel === channel.value)
  const others = covers.value.filter((c) => c.channel !== channel.value)
  return [...same, ...others]
})

const charCount = computed(() => content.value.replace(/\s+/g, '').length)
const readMinutes = computed(() => estimateMinutes(content.value))
const previewBlocks = computed(() => parsePreviewBlocks(content.value))
const previewTags = computed(() =>
  tags.value
    .replace(/，|、/g, ',')
    .split(',')
    .map((x) => x.trim().replace(/^#/, ''))
    .filter(Boolean)
    .slice(0, 5)
)

const statusCounts = computed(() => {
  const map: Record<string, number> = { ALL: items.value.length, DRAFT: 0, PENDING: 0, REJECTED: 0, PUBLISHED: 0, WITHDRAWN: 0 }
  for (const it of items.value) {
    if (map[it.status] !== undefined) map[it.status] += 1
  }
  return map
})

// One recovery copy per server submission and one for the new article in this tab.
function fields(){return {channel:channel.value,title:title.value,summary:summary.value,content:content.value,coverImage:coverImage.value,tags:tags.value,sourceName:sourceName.value}}
type Backup=ReturnType<typeof fields>&{id:number;version:number;time:number}
const backups=ref<Backup[]>([]),storageError=ref(false),dirty=ref(false),savedAt=ref('')
const prefix=()=> 'tide:compose:v1:'+newsSession.me.id+':'
let baseline=JSON.stringify(fields()),loadToken=0
function readCopies(){
 backups.value=[]
 try{
  for(const key of Object.keys(sessionStorage).filter(k=>k.startsWith(prefix()))){
   const copy:Backup=JSON.parse(sessionStorage.getItem(key)||'null')
   if(copy&&typeof copy.content==='string'&&typeof copy.title==='string'&&key===prefix()+copy.id&&Date.now()-copy.time<86400000)backups.value.push(copy)
   else sessionStorage.removeItem(key)
  }
  backups.value.sort((a,b)=>b.time-a.time)
 }catch{storageError.value=true}
}
function forget(id:number){
 try{sessionStorage.removeItem(prefix()+id);backups.value=backups.value.filter(x=>x.id!==id)}
 catch{storageError.value=true}
}
function rememberClean(){
 baseline=JSON.stringify(fields());dirty.value=false;savedAt.value=''
}
function backup(){
 if(!newsSession.me.id||!isEditable.value)return
 const value=fields()
 if(JSON.stringify(value)===baseline){
   if(dirty.value)forget(editingId.value)
   dirty.value=false;savedAt.value=''
   return
 }
 dirty.value=true
 try{
  const copy={...value,id:editingId.value,version:editingVersion.value,time:Date.now()}
  sessionStorage.setItem(prefix()+copy.id,JSON.stringify(copy))
  backups.value=[copy,...backups.value.filter(x=>x.id!==copy.id)]
  savedAt.value=new Date().toLocaleTimeString('zh-CN',{hour12:false})
  storageError.value=false
 }catch{storageError.value=true}
}
watch(fields,backup)
function restore(copy:Backup){
 const original=items.value.find(x=>x.id===copy.id)
 const current=original&&original.version===copy.version&&['DRAFT','REJECTED'].includes(original.status)
 if(!current&&copy.id&&backups.value.some(x=>!x.id)){err.value='请先保存或放弃未完成的新稿，再将旧版本另存为新稿。';return}
 if(current&&original)selectSubmission(original)
 else resetNew()
 title.value=copy.title;summary.value=copy.summary;tags.value=copy.tags;sourceName.value=copy.sourceName
 content.value=copy.content;channel.value=copy.channel;coverImage.value=copy.coverImage
 if(copy.id&&!current)notify('原稿状态已更新，已作为新稿打开','info')
 backup()
 if(copy.id&&!current&&!storageError.value)forget(copy.id)
}
const recoverable=computed(()=>backups.value.filter(x=>!dirty.value||x.id!==editingId.value))
const unresolved=computed(()=>recoverable.value.some(x=>x.id===editingId.value))
function beforeExit(e:BeforeUnloadEvent){
 if(storageError.value&&dirty.value){e.preventDefault();e.returnValue=''}
}
function keyboard(e:KeyboardEvent){if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&newsSession.me.id>0&&isEditable.value){e.preventDefault();void handleSaveDraft()}}
onMounted(()=>{window.addEventListener('beforeunload',beforeExit);window.addEventListener('keydown',keyboard)})
onBeforeUnmount(()=>{window.removeEventListener('beforeunload',beforeExit);window.removeEventListener('keydown',keyboard)})
function resetNew() {
  editingId.value = 0
  editingVersion.value = 0
  editingStatus.value = 'DRAFT'
  editingReviewNote.value = ''
  editingReviewerName.value = ''
  editingArticleId.value = null
  channel.value = 'sports'
  title.value = ''
  summary.value = ''
  content.value = ''
  coverImage.value = '/news/images/news-sports.jpg'
  tags.value = ''
  sourceName.value = '读者来稿'
  mode.value = 'edit'
  rememberClean()
  err.value = ''
}

function selectSubmission(item: EditorialSubmission) {
  editingId.value = item.id
  editingVersion.value = item.version
  editingStatus.value = item.status
  editingReviewNote.value = item.reviewNote || ''
  editingReviewerName.value = item.reviewerName || ''
  editingArticleId.value = item.articleId
  channel.value = item.channel
  title.value = item.title
  summary.value = item.summary
  content.value = item.content
  coverImage.value = item.coverImage || `/news/images/news-${item.channel}.jpg`
  tags.value = item.tags || ''
  sourceName.value = item.sourceName || '读者来稿'
  err.value = ''
  mode.value = item.status === 'DRAFT' || item.status === 'REJECTED' ? 'edit' : 'preview'
  rememberClean()
}

function onChannelChange(next: ChannelKey) {
  const prevDefault = `/news/images/news-${channel.value}.jpg`
  channel.value = next
  if (!coverImage.value || coverImage.value === prevDefault) {
    coverImage.value = `/news/images/news-${next}.jpg`
  }
}

function insertBlock(prefix: string) {
  if (!isEditable.value) return
  const base = content.value.trimEnd()
  content.value = base ? `${base}\n\n${prefix}` : prefix
  contentEl.value?.focus()
}

async function loadMine(preserveId = 0) {
  const v=++loadToken
  if (newsSession.me.id <= 0) {
    items.value = []
    return
  }
  loading.value = true
  err.value = ''
  try {
    const res = await editorialApi.listMine()
    if(v!==loadToken)return
    items.value = Array.isArray(res.items) ? res.items : []
    if (Array.isArray(res.covers) && res.covers.length > 0) {
      covers.value = res.covers
    }
    if (preserveId > 0) {
      const target = items.value.find((x) => x.id === preserveId)
      if (target) selectSubmission(target)
    }
  } catch (e: any) {
    if(v===loadToken)err.value = e.message || '加载投稿列表失败'
  } finally {
    if(v===loadToken)loading.value = false
  }
}

async function handleSaveDraft() {
  if (!isEditable.value || busy.value || unresolved.value) return
  err.value = ''
  if (!title.value.trim() && !content.value.trim() && !summary.value.trim()) {
    err.value = '请先填写标题或正文后再保存草稿'
    return
  }
  busy.value = true
  try {
    const account=newsSession.me.id
    const { item } = await editorialApi.saveDraft({
      id: editingId.value || undefined,
      version: editingVersion.value || undefined,
      channel: channel.value,
      title: title.value.trim(),
      summary: summary.value.trim(),
      content: content.value,
      coverImage: coverImage.value,
      tags: tags.value.trim(),
      sourceName: sourceName.value.trim() || '读者来稿'
    })
    notify('草稿已保存至服务器', 'success')
    if(account!==newsSession.me.id)return
    forget(editingId.value)
    selectSubmission(item)
    await loadMine(item.id)
  } catch (e: any) {
    err.value = e.message || '保存草稿失败'
  } finally {
    busy.value = false
  }
}

async function handleSubmit() {
  if (!isEditable.value || busy.value || unresolved.value) return
  err.value = ''
  if (title.value.trim().length < 4) {
    err.value = '送审标题至少需要 4 个字符'
    return
  }
  if (summary.value.trim().length < 10) {
    err.value = '送审导语摘要至少需要 10 个字符'
    return
  }
  if (content.value.trim().length < 30) {
    err.value = '送审正文至少需要 30 个字符'
    return
  }
  busy.value = true
  try {
    const wasRejected = editingStatus.value === 'REJECTED'
    const account=newsSession.me.id
    const { item } = await editorialApi.submit({
      id: editingId.value || undefined,
      version: editingVersion.value || undefined,
      channel: channel.value,
      title: title.value.trim(),
      summary: summary.value.trim(),
      content: content.value,
      coverImage: coverImage.value,
      tags: tags.value.trim(),
      sourceName: sourceName.value.trim() || '读者来稿'
    })
    notify(wasRejected ? '修改稿已重新送审，请等待编辑部复核' : '稿件已提交编辑部审核', 'success')
    if(account!==newsSession.me.id)return
    forget(editingId.value)
    selectSubmission(item)
    await loadMine(item.id)
  } catch (e: any) {
    err.value = e.message || '提交审核失败'
  } finally {
    busy.value = false
  }
}

async function handleDelete() {
  if (!canDelete.value || busy.value) return
  busy.value = true
  err.value = ''
  try {
    const account=newsSession.me.id
    await editorialApi.deleteDraft(editingId.value)
    if(account!==newsSession.me.id)return
    forget(editingId.value)
    notify('草稿已删除', 'info')
    resetNew()
    await loadMine()
  } catch (e: any) {
    err.value = e.message || '删除草稿失败'
  } finally {
    busy.value = false
  }
}

watch(
  () => newsSession.me.id,
  (uid) => {
    resetNew()
    loadToken++;backups.value=[];items.value=[];storageError.value=false;loading.value=false
    if (uid > 0){readCopies();loadMine()}
    else items.value = []
  },
  { immediate: true }
)
</script>

<template>
  <div class="container contrib-page">
    <div class="page-head">
      <div>
        <span class="kicker">TIDE NEWSROOM · 投稿与创作</span>
        <h1>稿件创作工作台</h1>
        <p>撰写深度评测、行业观察或体验笔记；支持随时保存草稿、精选封面、实时预览与编辑部送审。</p>
      </div>
      <div class="head-acts">
        <router-link v-if="newsSession.me.role === 'EDITOR'" to="/editor" class="btn btn-outline btn-sm">
          <NewsIcon name="shield" :size="14" /> 编辑部审稿台
        </router-link>
        <button
          v-if="newsSession.me.id > 0"
          type="button"
          class="btn btn-primary btn-sm"
          data-testid="editorial-new"
          :disabled="busy||(!editingId&&dirty)" @click="resetNew"
        >
          <NewsIcon name="edit" :size="14" /> 新建稿件
        </button>
      </div>
    </div>

    <!-- 未登录提示 -->
    <section v-if="newsSession.me.id <= 0" class="card guest-card">
      <span class="guest-ico"><NewsIcon name="edit" :size="26" /></span>
      <h2>登录后开始投稿与管理草稿</h2>
      <p>稿件按账号独立保存在服务端，支持跨设备继续编辑、查看退回意见与审批上线进度。</p>
      <button type="button" class="btn btn-primary" @click="newsSession.authOpen = true">
        <NewsIcon name="user" :size="15" /> 登录 / 注册账号
      </button>
    </section>

    <div v-else class="studio-grid">
      <!-- 左侧：我的稿件列表 -->
      <aside class="card mine-pane" aria-label="我的稿件列表">
        <div class="mine-head">
          <h2>我的稿件</h2>
          <span class="mine-total">{{ items.length }} 篇</span>
        </div>

        <div class="status-chips" role="tablist" aria-label="按状态筛选稿件">
          <button
            v-for="key in (['ALL', 'DRAFT', 'PENDING', 'REJECTED', 'PUBLISHED', 'WITHDRAWN'] as const)"
            :key="key"
            type="button"
            :class="['st-chip', { active: filterStatus === key }]"
            :aria-pressed="filterStatus === key"
            @click="filterStatus = key"
          >
            {{ key === 'ALL' ? '全部' : EDITORIAL_STATUS_LABELS[key] }}
            <small>{{ statusCounts[key] || 0 }}</small>
          </button>
        </div>

        <div v-if="loading" class="mine-empty">正在加载你的稿件…</div>
        <div v-else-if="filteredItems.length === 0" class="mine-empty">
          <p>{{ items.length === 0 ? '还没有稿件记录' : '当前筛选下暂无稿件' }}</p>
          <small>在编辑区保存草稿或直接提交编辑部审核。</small>
        </div>
        <div v-else class="mine-list">
          <button
            v-for="it in filteredItems"
            :key="it.id"
            type="button"
            :data-testid="`mine-item-${it.id}`"
            :class="['mine-item', { active: editingId === it.id }]"
            :disabled="busy" @click="selectSubmission(it)"
          >
            <img :src="it.coverImage" :alt="it.title || '稿件封面'" class="mine-thumb" />
            <div class="mine-copy">
              <div class="mine-meta-row">
                <span :class="['ed-pill', `st-${it.status.toLowerCase()}`]">
                  {{ EDITORIAL_STATUS_LABELS[it.status] }}
                </span>
                <span class="mine-ver">v{{ it.version }}</span>
              </div>
              <strong class="mine-title">{{ it.title || '未命名草稿' }}</strong>
              <small class="mine-sub">{{ CHANNEL_LABELS[it.channel] || it.channel }} · {{ it.updatedAt?.slice(0, 16) }}</small>
              <p v-if="it.status === 'REJECTED' && it.reviewNote" class="mine-reject">
                退回：{{ it.reviewNote }}
              </p>
            </div>
          </button>
        </div>
      </aside>

      <!-- 右侧：编辑器与实时预览 -->
      <section class="card compose-pane">
        <div v-if="recoverable.length" class="recovery" role="status">
          <b>本标签页有未同步的内容</b><p v-if="unresolved">请先恢复或放弃此稿的副本，以免覆盖未保存的内容。</p>
          <div v-for="c in recoverable" :key="c.id"><span>{{c.title||'未命名草稿'}} · {{new Date(c.time).toLocaleTimeString()}}</span>
           <button class="btn btn-outline btn-sm" :disabled="busy||loading" @click="restore(c)">恢复编辑</button>
           <button class="btn btn-sm" :disabled="busy" @click="forget(c.id)">放弃副本</button>
          </div>
        </div>
        <div class="compose-bar">
          <div class="compose-info">
            <span :class="['ed-pill', `st-${editingStatus.toLowerCase()}`]">
              {{ editingId ? EDITORIAL_STATUS_LABELS[editingStatus] : '新稿件' }}
            </span>
            <span v-if="editingId" class="meta-muted">编号 #{{ editingId }} · 版本 v{{ editingVersion }}</span>
            <span class="meta-muted">{{ charCount }} 字 · 约 {{ readMinutes }} 分钟阅读</span>
          </div>
          <div class="mode-seg" role="tablist" aria-label="编辑与预览切换">
            <button
              type="button"
              :class="['seg-btn', { active: mode === 'edit' }]"
              :aria-pressed="mode === 'edit'"
              :disabled="!isEditable"
              @click="mode = 'edit'"
            >
              编辑正文
            </button>
            <button
              type="button"
              data-testid="editorial-preview-toggle"
              :class="['seg-btn', { active: mode === 'preview' }]"
              :aria-pressed="mode === 'preview'"
              @click="mode = 'preview'"
            >
              <NewsIcon name="eye" :size="13" /> 实时预览
            </button>
          </div>
        </div>

        <!-- 状态提示横幅 -->
        <div v-if="editingStatus === 'REJECTED' && editingReviewNote" class="banner banner-reject" role="status">
          <NewsIcon name="alert" :size="16" />
          <div>
            <strong>编辑部退回修改意见{{ editingReviewerName ? `（${editingReviewerName}）` : '' }}</strong>
            <p>{{ editingReviewNote }}</p>
          </div>
        </div>

        <div v-else-if="editingStatus === 'PENDING'" class="banner banner-pending" role="status">
          <NewsIcon name="clock" :size="16" />
          <div>
            <strong>稿件审核中</strong>
            <p>已进入编辑部审稿队列，审核完成前暂不可编辑；审批通过后将自动进入潮汐资讯信息流。</p>
          </div>
        </div>

        <div v-else-if="editingStatus === 'PUBLISHED'" class="banner banner-pub" role="status">
          <NewsIcon name="check" :size="16" />
          <div class="banner-pub-row">
            <div>
              <strong>稿件已审批发布</strong>
              <p>读者现已在首页信息流与频道中可读到这篇报道。</p>
            </div>
            <router-link v-if="editingArticleId" :to="`/article/${editingArticleId}`" class="btn btn-primary btn-sm">
              查看线上报道 →
            </router-link>
          </div>
        </div>

        <div v-else-if="editingStatus === 'WITHDRAWN'" class="banner banner-reject" role="status">
          <NewsIcon name="lock" :size="16" />
          <div>
            <strong>稿件已被编辑部撤回</strong>
            <p>{{ editingReviewNote || '该已发布报道当前已下架，如需继续发稿可新建稿件重新投稿。' }}</p>
          </div>
        </div>

        <div v-if="err" class="err-box" role="alert">
          <NewsIcon name="alert" :size="15" />
          <span>{{ err }}</span>
        </div>

        <!-- 编辑表单 -->
        <form v-if="mode === 'edit' && isEditable" :inert="busy||unresolved" class="compose-form" @submit.prevent="handleSubmit">
          <div class="draft-line" role="status" :class="{warn:storageError}">
           <span>{{storageError?'本地空间不可用，请及时保存到服务器':savedAt?'本页已暂存 · '+savedAt:'仅在当前标签页暂存，关闭前请保存草稿'}}</span><kbd>Ctrl + S</kbd>
          </div>
          <div class="form-row-2">
            <label class="field">
              <span>所属频道</span>
              <select
                id="ed-channel"
                :value="channel"
                @change="onChannelChange(($event.target as HTMLSelectElement).value as ChannelKey)"
              >
                <option v-for="c in channels" :key="c.key" :value="c.key">{{ c.label }}</option>
              </select>
            </label>
            <label class="field">
              <span>专栏署名</span>
              <input
                id="ed-source"
                v-model="sourceName"
                maxlength="40"
                placeholder="例如：读者来稿、装备笔记"
              />
            </label>
          </div>

          <label class="field">
            <span>稿件标题 <small>（送审需 4–160 字）</small></span>
            <input
              id="ed-title"
              v-model="title"
              maxlength="160"
              placeholder="清晰概括报道核心观点，避免空泛标题…"
            />
          </label>

          <label class="field">
            <span>导语摘要 <small>（送审需 10–320 字，展示在首页信息流与文章引言）</small></span>
            <textarea
              id="ed-summary"
              v-model="summary"
              rows="2"
              maxlength="320"
              placeholder="用一两句话提炼这篇报道的背景与核心发现…"
            ></textarea>
          </label>

          <label class="field">
            <span>话题标签 <small>（逗号分隔，最多 5 个，例如：跑鞋,碳板,实测）</small></span>
            <input
              id="ed-tags"
              v-model="tags"
              maxlength="160"
              placeholder="例如：声学评测,降噪耳机,通勤体验"
            />
          </label>

          <!-- 精选封面选择器 -->
          <div class="field">
            <div class="cover-head">
              <span>选择报道封面 <small>（已优先推荐当前频道高清图库）</small></span>
              <span class="cover-picked-path">{{ coverImage.split('/').pop() }}</span>
            </div>
            <div class="cover-grid" role="radiogroup" aria-label="选择报道封面">
              <button
                v-for="c in orderedCovers"
                :key="c.url"
                type="button"
                :class="['cover-opt', { selected: coverImage === c.url }]"
                :aria-pressed="coverImage === c.url"
                @click="coverImage = c.url"
              >
                <img :src="c.url" :alt="c.label" loading="lazy" />
                <span class="cover-lbl">{{ c.label }}</span>
                <span v-if="coverImage === c.url" class="cover-check" aria-hidden="true">
                  <NewsIcon name="check" :size="12" />
                </span>
              </button>
            </div>
          </div>

          <!-- 正文编辑 -->
          <div class="field">
            <div class="body-head">
              <span>正文内容 <small>（空行分段，支持 ## 小标题 与 &gt; 引用，送审需 30 字以上）</small></span>
              <div class="fmt-tools">
                <button type="button" class="fmt-btn" @click="insertBlock('## 小标题\n\n')">+ 小标题</button>
                <button type="button" class="fmt-btn" @click="insertBlock('> 引用观点或实测结论\n\n')">+ 引用</button>
              </div>
            </div>
            <textarea
              id="ed-content"
              ref="contentEl"
              v-model="content"
              rows="11"
              maxlength="12000"
              placeholder="开始撰写正文。建议每段聚焦一个事实或评测维度，使用空行分隔段落……"
            ></textarea>
          </div>

          <div class="form-actions">
            <button
              type="button"
              data-testid="editorial-save-draft"
              class="btn btn-outline"
              :disabled="busy"
              @click="handleSaveDraft"
            >
              保存草稿
            </button>
            <button
              type="submit"
              data-testid="editorial-submit"
              class="btn btn-crimson"
              :disabled="busy"
            >
              <NewsIcon name="send" :size="14" />
              <span>{{ editingStatus === 'REJECTED' ? '修改并重新送审' : '提交编辑部审核' }}</span>
            </button>
            <button
              v-if="canDelete"
              type="button"
              data-testid="editorial-delete"
              class="btn btn-outline del-btn"
              :disabled="busy"
              @click="handleDelete"
            >
              <NewsIcon name="trash" :size="14" /> 删除
            </button>
          </div>
        </form>

        <!-- 实时预览 / 只读审阅视图 -->
        <article v-else class="preview-sheet" data-testid="editorial-preview">
          <div class="pv-crumb">
            <span>潮汐资讯</span>
            <i>/</i>
            <span>{{ CHANNEL_LABELS[channel] || channel }}</span>
          </div>
          <h2 class="pv-title">{{ title || '（尚未填写标题）' }}</h2>
          <p v-if="summary" class="pv-summary">{{ summary }}</p>
          <div class="pv-meta">
            <strong>{{ newsSession.me.username }}</strong>
            <span>{{ sourceName || '读者来稿' }}</span>
            <span>约 {{ readMinutes }} 分钟阅读</span>
          </div>
          <figure class="pv-cover">
            <img :src="coverImage" :alt="title || '封面预览'" />
          </figure>
          <div v-if="previewBlocks.length === 0" class="pv-empty">暂无正文内容，切回「编辑正文」开始撰写。</div>
          <div v-else class="pv-body">
            <template v-for="(blk, idx) in previewBlocks" :key="idx">
              <h2 v-if="blk.kind === 'h2'">{{ blk.lines.join(' ') }}</h2>
              <h3 v-else-if="blk.kind === 'h3'">{{ blk.lines.join(' ') }}</h3>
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
          <div v-if="previewTags.length > 0" class="pv-tags">
            <span v-for="t in previewTags" :key="t"># {{ t }}</span>
          </div>
          <div v-if="isEditable" class="pv-foot">
            <button type="button" class="btn btn-outline btn-sm" @click="mode = 'edit'">返回编辑</button>
            <button type="button" class="btn btn-crimson btn-sm" :disabled="busy" @click="handleSubmit">
              <NewsIcon name="send" :size="13" />
              <span>{{ editingStatus === 'REJECTED' ? '确认重新送审' : '确认提交审核' }}</span>
            </button>
          </div>
        </article>
      </section>
    </div>
  </div>
</template>

<style scoped>
.recovery{border-radius:12px;background:#fff6e5;padding:14px 16px;color:#704108;margin-bottom:14px;font-size:14px}
.recovery div,.draft-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.recovery div{margin-top:9px}.recovery span,.draft-line span{flex:1 1 155px;overflow-wrap:anywhere}
.draft-line{background:#eff7f4;color:#236347;padding:10px 12px;border-radius:10px;font-size:13px}
.draft-line.warn{background:#fff2e5;color:#8e3903}.draft-line kbd{font:inherit;font-size:12px;background:white;border:1px solid #0002;padding:3px 7px;border-radius:6px}

.contrib-page {
  padding-top: 24px;
  padding-bottom: 36px;
}
.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
.kicker {
  display: inline-block;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: var(--crimson);
  margin-bottom: 6px;
}
.page-head h1 {
  font-family: var(--serif);
  font-size: clamp(22px, 2.4vw, 30px);
  line-height: 1.25;
}
.page-head p {
  margin-top: 6px;
  font-size: 13.5px;
  color: var(--ink-2);
}
.head-acts {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.guest-card {
  padding: 56px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.guest-ico {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: var(--surface-soft);
  color: var(--crimson);
  display: grid;
  place-items: center;
}
.guest-card h2 { font-family: var(--serif); font-size: 21px; }
.guest-card p { font-size: 13.5px; color: var(--ink-2); max-width: 460px; }

.studio-grid {
  display: grid;
  grid-template-columns: 320px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.mine-pane {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.mine-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.mine-head h2 { font-family: var(--serif); font-size: 17px; }
.mine-total { font-size: 12px; color: var(--ink-3); }

.status-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.st-chip {
  border: 1px solid var(--border);
  background: #fff;
  color: var(--ink-2);
  padding: 4px 9px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.st-chip small { font-size: 11px; opacity: 0.72; }
.st-chip.active {
  background: var(--ink);
  color: #fff;
  border-color: var(--ink);
}

.mine-empty {
  padding: 28px 12px;
  text-align: center;
  color: var(--ink-3);
  font-size: 13px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.mine-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 680px;
  overflow-y: auto;
}
.mine-item {
  width: 100%;
  display: grid;
  grid-template-columns: 74px minmax(0, 1fr);
  gap: 10px;
  padding: 9px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: #fff;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.mine-item:hover { border-color: var(--border-strong); background: var(--paper); }
.mine-item.active { border-color: var(--crimson); background: #fff6f5; }
.mine-thumb {
  width: 74px;
  height: 54px;
  border-radius: 6px;
  object-fit: cover;
}
.mine-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.mine-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.mine-ver { font-size: 11px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
.mine-title {
  font-size: 13.5px;
  line-height: 1.38;
  color: var(--ink);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.mine-sub { font-size: 11.5px; color: var(--ink-3); }
.mine-reject {
  font-size: 11.5px;
  color: var(--crimson);
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
}
.st-draft { background: #f1f5f9; color: #475569; }
.st-pending { background: #fef3c7; color: #92400e; }
.st-rejected { background: #fee2e2; color: #b91c1c; }
.st-published { background: #dcfce7; color: #166534; }
.st-withdrawn { background: #e2e8f0; color: #475569; }

.compose-pane {
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.compose-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--border);
}
.compose-info {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.meta-muted { font-size: 12.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; }

.mode-seg {
  display: inline-flex;
  background: var(--surface-soft);
  padding: 3px;
  border-radius: 10px;
  gap: 2px;
}
.seg-btn {
  border: none;
  background: transparent;
  padding: 5px 12px;
  border-radius: 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-2);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.seg-btn.active {
  background: #fff;
  color: var(--ink);
  box-shadow: var(--shadow-sm);
}
.seg-btn:disabled { opacity: 0.45; cursor: not-allowed; }

.banner {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 10px;
  font-size: 13px;
  line-height: 1.55;
}
.banner strong { display: block; margin-bottom: 2px; }
.banner-reject { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
.banner-pending { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; }
.banner-pub { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
.banner-pub-row {
  flex: 1;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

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
}

.compose-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.form-row-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.field > span,
.cover-head > span:first-child,
.body-head > span:first-child {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
}
.field small {
  font-weight: 400;
  color: var(--ink-3);
  font-size: 12px;
}
.field input,
.field select,
.field textarea {
  width: 100%;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: #fff;
  font-size: 14px;
  color: var(--ink);
  font-family: inherit;
  transition: border-color 0.15s;
}
.field textarea {
  resize: vertical;
  line-height: 1.75;
}
.field input:focus,
.field select:focus,
.field textarea:focus {
  outline: none;
  border-color: var(--crimson);
}

.cover-head,
.body-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.cover-picked-path {
  font-size: 11.5px;
  color: var(--ink-3);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.cover-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 9px;
}
.cover-opt {
  position: relative;
  border: 2px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--surface-soft);
  padding: 0;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  text-align: left;
  transition: border-color 0.15s, transform 0.15s;
}
.cover-opt:hover { border-color: var(--ink-2); }
.cover-opt.selected { border-color: var(--crimson); box-shadow: 0 0 0 2px rgba(211, 43, 38, 0.15); }
.cover-opt img {
  width: 100%;
  aspect-ratio: 16 / 10;
  object-fit: cover;
  display: block;
}
.cover-lbl {
  padding: 5px 7px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  background: #fff;
}
.cover-check {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--crimson);
  color: #fff;
  display: grid;
  place-items: center;
}

.fmt-tools {
  display: flex;
  gap: 6px;
}
.fmt-btn {
  border: 1px solid var(--border-strong);
  background: var(--surface-soft);
  color: var(--ink-2);
  padding: 3px 10px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.fmt-btn:hover { background: #fff; color: var(--crimson); border-color: var(--crimson); }

.form-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--border);
}
.del-btn { margin-left: auto; color: var(--crimson); }

/* Live Preview Sheet */
.preview-sheet {
  max-width: 720px;
  margin: 0 auto;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.pv-crumb {
  display: flex;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--crimson);
}
.pv-crumb i { font-style: normal; color: var(--ink-3); }
.pv-title {
  font-family: var(--serif);
  font-size: clamp(22px, 2.5vw, 32px);
  line-height: 1.35;
  overflow-wrap: anywhere;
}
.pv-summary {
  padding: 13px 16px;
  border-left: 3px solid var(--crimson);
  background: #f6f7f9;
  font-size: 15px;
  line-height: 1.75;
  color: var(--ink-2);
}
.pv-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 13px;
  color: var(--ink-3);
}
.pv-meta strong { color: var(--ink); }
.pv-cover {
  border-radius: 10px;
  overflow: hidden;
  aspect-ratio: 16 / 9;
  background: var(--surface-soft);
}
.pv-cover img { width: 100%; height: 100%; object-fit: cover; }
.pv-empty { padding: 28px 0; text-align: center; color: var(--ink-3); font-size: 14px; }
.pv-body { font-size: 16.5px; line-height: 1.92; color: #242429; overflow-wrap: anywhere; }
.pv-body p { margin-bottom: 1.1em; }
.pv-body h2 {
  font-family: var(--serif);
  font-size: 1.25em;
  margin: 1.5em 0 0.6em;
  padding-left: 10px;
  border-left: 3px solid var(--crimson);
}
.pv-body h3 { font-size: 1.1em; margin: 1.2em 0 0.5em; }
.pv-body blockquote {
  margin: 1.1em 0;
  padding: 10px 14px;
  border-left: 3px solid #cbd5e1;
  background: #f8f9fb;
  color: var(--ink-2);
}
.pv-tags { display: flex; flex-wrap: wrap; gap: 6px; }
.pv-tags span { font-size: 12px; padding: 3px 10px; border-radius: 6px; background: var(--surface-soft); color: var(--ink-2); }
.pv-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}

@media (max-width: 980px) {
  .studio-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .mine-list {
    max-height: 260px;
  }
  .cover-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 610px) {
  .contrib-page { padding-top: 16px; }
  .compose-pane { padding: 15px 14px; }
  .form-row-2 { grid-template-columns: minmax(0, 1fr); }
  .cover-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .field input,
  .field select,
  .field textarea { font-size: 15px; }
  .del-btn { margin-left: 0; }
  .form-actions .btn { flex: 1; justify-content: center; }
}
</style>
