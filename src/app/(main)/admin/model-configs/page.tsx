'use client'

import { useEffect, useMemo, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import AdminSidebar from '@/components/AdminSidebar'
import { useSession } from '@/lib/auth-client'
import { useAvatar } from '@/contexts/AvatarContext'
import { transferUrl } from '@/utils/locale'
import { generateDynamicTokenWithServerTime } from '@/utils/dynamicToken'
import { ExtendedUser } from '@/types/auth'

type ProtocolOption = {
  value: string
  label: string
  type: 'image' | 'video' | 'text' | 'both'
  description: string
}

type AdminModelConfig = {
  id: string
  name: string
  type: 'image' | 'video' | 'text'
  protocol: string
  enabled: boolean
  configured: boolean
  apiBaseUrl?: string | null
  apiKeyMasked?: string
  modelName?: string | null
  description?: string | null
  image?: string | null
  homepageCover?: string | null
  tags: string[]
  useI2i: boolean
  useT2i: boolean
  maxImages: number
  requiresLogin: boolean
  isRecommended: boolean
  cost?: number | null
  normalSteps?: number | null
  highSteps?: number | null
  normalResolutionPixels?: number | null
  highResolutionPixels?: number | null
  mode?: string | null
  defaultVideoSeconds?: number | null
  minVideoSeconds?: number | null
  maxVideoSeconds?: number | null
  maxReferenceImages?: number | null
  allowedAspectRatios: string[]
  config: Record<string, unknown>
  defaultTextOrder?: number | null
  sortOrder: number
}

type ResponseShape = {
  models: AdminModelConfig[]
  protocolOptions: ProtocolOption[]
  summary: {
    total: number
    configured: number
    enabled: number
    image: number
    video: number
    text: number
  }
  sources: Record<string, unknown>
}

type TabKey = 'all' | 'image' | 'video' | 'text' | 'disabled'

type FormState = {
  id: string
  name: string
  type: 'image' | 'video' | 'text'
  protocol: string
  enabled: boolean
  configured: boolean
  apiBaseUrl: string
  apiKey: string
  modelName: string
  description: string
  image: string
  homepageCover: string
  tags: string
  useI2i: boolean
  useT2i: boolean
  maxImages: string
  requiresLogin: boolean
  isRecommended: boolean
  cost: string
  normalSteps: string
  highSteps: string
  normalResolutionPixels: string
  highResolutionPixels: string
  mode: string
  defaultVideoSeconds: string
  minVideoSeconds: string
  maxVideoSeconds: string
  maxReferenceImages: string
  allowedAspectRatios: string
  config: string
  defaultTextOrder: string
  sortOrder: string
}

type DiscoveredModel = {
  sourceUrl: string
  id: string
  name: string
  type: 'image' | 'video' | 'text'
  protocol: string
  modelName: string
  description: string
  selected: boolean
}

const emptyForm: FormState = {
  id: '',
  name: '',
  type: 'image',
  protocol: 'openai-images',
  enabled: true,
  configured: true,
  apiBaseUrl: '',
  apiKey: '',
  modelName: '',
  description: '',
  image: '',
  homepageCover: '',
  tags: '',
  useI2i: true,
  useT2i: true,
  maxImages: '3',
  requiresLogin: false,
  isRecommended: false,
  cost: '',
  normalSteps: '',
  highSteps: '',
  normalResolutionPixels: '',
  highResolutionPixels: '',
  mode: 'image-to-video',
  defaultVideoSeconds: '',
  minVideoSeconds: '',
  maxVideoSeconds: '',
  maxReferenceImages: '',
  allowedAspectRatios: '',
  config: '{}',
  defaultTextOrder: '',
  sortOrder: '0',
}

function modelToForm(model: AdminModelConfig): FormState {
  return {
    id: model.id,
    name: model.name,
    type: model.type,
    protocol: model.protocol,
    enabled: model.enabled,
    configured: model.configured,
    apiBaseUrl: model.apiBaseUrl || '',
    apiKey: '',
    modelName: model.modelName || '',
    description: model.description || '',
    image: model.image || '',
    homepageCover: model.homepageCover || '',
    tags: model.tags.join(', '),
    useI2i: model.useI2i,
    useT2i: model.useT2i,
    maxImages: String(model.maxImages ?? 0),
    requiresLogin: model.requiresLogin,
    isRecommended: model.isRecommended,
    cost: model.cost === null || model.cost === undefined ? '' : String(model.cost),
    normalSteps: model.normalSteps === null || model.normalSteps === undefined ? '' : String(model.normalSteps),
    highSteps: model.highSteps === null || model.highSteps === undefined ? '' : String(model.highSteps),
    normalResolutionPixels: model.normalResolutionPixels === null || model.normalResolutionPixels === undefined ? '' : String(model.normalResolutionPixels),
    highResolutionPixels: model.highResolutionPixels === null || model.highResolutionPixels === undefined ? '' : String(model.highResolutionPixels),
    mode: model.mode || 'image-to-video',
    defaultVideoSeconds: model.defaultVideoSeconds === null || model.defaultVideoSeconds === undefined ? '' : String(model.defaultVideoSeconds),
    minVideoSeconds: model.minVideoSeconds === null || model.minVideoSeconds === undefined ? '' : String(model.minVideoSeconds),
    maxVideoSeconds: model.maxVideoSeconds === null || model.maxVideoSeconds === undefined ? '' : String(model.maxVideoSeconds),
    maxReferenceImages: model.maxReferenceImages === null || model.maxReferenceImages === undefined ? '' : String(model.maxReferenceImages),
    allowedAspectRatios: model.allowedAspectRatios.join(', '),
    config: JSON.stringify(model.config || {}, null, 2),
    defaultTextOrder: model.defaultTextOrder === null || model.defaultTextOrder === undefined ? '' : String(model.defaultTextOrder),
    sortOrder: String(model.sortOrder ?? 0),
  }
}

function numberOrNull(value: string) {
  return value.trim() === '' ? null : Number(value)
}

export default function AdminModelConfigsPage() {
  const { data: session, isPending: sessionLoading } = useSession()
  const { avatar: globalAvatar } = useAvatar()
  const router = useRouter()

  const [isAdmin, setIsAdmin] = useState(false)
  const [checkingAdmin, setCheckingAdmin] = useState(true)
  const [currentUserAvatar, setCurrentUserAvatar] = useState('')
  const [data, setData] = useState<ResponseShape | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [activeTab, setActiveTab] = useState<TabKey>('all')
  const [form, setForm] = useState<FormState>(emptyForm)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [discoverUrls, setDiscoverUrls] = useState('')
  const [discoverApiKey, setDiscoverApiKey] = useState('')
  const [discovering, setDiscovering] = useState(false)
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredModel[]>([])
  const [uploadingField, setUploadingField] = useState<null | 'image' | 'homepageCover'>(null)

  useEffect(() => {
    const navbar = document.getElementById('main-nav')
    const footer = document.querySelector('footer')
    const mobileNavbar = document.querySelector('nav')
    if (navbar) navbar.style.display = 'none'
    if (footer) footer.style.display = 'none'
    if (mobileNavbar && mobileNavbar.id !== 'main-nav') {
      const parent = mobileNavbar.closest('.lg\\:hidden') as HTMLElement | null
      if (parent) parent.style.display = 'none'
    }
    return () => {
      if (navbar) navbar.style.display = ''
      if (footer) footer.style.display = ''
      if (mobileNavbar && mobileNavbar.id !== 'main-nav') {
        const parent = mobileNavbar.closest('.lg\\:hidden') as HTMLElement | null
        if (parent) parent.style.display = ''
      }
    }
  }, [])

  useEffect(() => {
    const checkAdmin = async () => {
      if (sessionLoading) return
      if (!session?.user) {
        router.push(transferUrl('/'))
        return
      }
      try {
        const token = await generateDynamicTokenWithServerTime()
        const response = await fetch('/api/admin/check', {
          headers: { Authorization: `Bearer ${token}` },
        })
        const result = await response.json()
        if (!response.ok || !result.isAdmin) {
          router.push(transferUrl('/'))
          return
        }
        setIsAdmin(true)
      } catch (error) {
        console.error('Failed to check admin status:', error)
        router.push(transferUrl('/'))
      } finally {
        setCheckingAdmin(false)
      }
    }
    checkAdmin()
  }, [session, sessionLoading, router])

  useEffect(() => {
    const fetchCurrentUser = async () => {
      if (!session?.user) return
      try {
        const response = await fetch(`/api/admin/users?t=${Date.now()}`)
        if (response.ok) {
          const result = await response.json()
          const currentUser = result.users?.find((user: any) => user.id === session.user.id)
          if (currentUser?.avatar) setCurrentUserAvatar(currentUser.avatar)
        }
      } catch (error) {
        console.error('Failed to fetch current user avatar:', error)
      }
    }
    fetchCurrentUser()
  }, [session?.user])

  const fetchModelConfigs = async () => {
    try {
      setLoading(true)
      const response = await fetch(`/api/admin/model-configs?t=${Date.now()}`, { cache: 'no-store' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || '获取模型配置失败')
      setData(result)
    } catch (error) {
      console.error('Failed to fetch model configs:', error)
      setMessage({ type: 'error', text: error instanceof Error ? error.message : '获取模型配置失败' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (isAdmin && !checkingAdmin) fetchModelConfigs()
  }, [isAdmin, checkingAdmin])

  const protocolOptions = useMemo(() => {
    const options = data?.protocolOptions || []
    return options.filter(option => option.type === 'both' || option.type === form.type)
  }, [data?.protocolOptions, form.type])

  const filteredModels = useMemo(() => {
    const models = data?.models || []
    const keyword = query.trim().toLowerCase()
    return models.filter(model => {
      const matchTab = activeTab === 'all' || model.type === activeTab || (activeTab === 'disabled' && !model.enabled)
      const matchKeyword =
        keyword === '' ||
        model.id.toLowerCase().includes(keyword) ||
        model.name.toLowerCase().includes(keyword) ||
        model.protocol.toLowerCase().includes(keyword) ||
        (model.modelName || '').toLowerCase().includes(keyword)
      return matchTab && matchKeyword
    })
  }, [activeTab, data?.models, query])

  const resetForm = () => {
    setEditingId(null)
    setForm(emptyForm)
  }

  const selectModel = (model: AdminModelConfig) => {
    setEditingId(model.id)
    setForm(modelToForm(model))
    setMessage(null)
  }

  const updateForm = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm(current => ({ ...current, [key]: value }))
  }

  const handleUploadField = async (field: 'image' | 'homepageCover', file: File | null) => {
    if (!file) return
    try {
      setUploadingField(field)
      const formData = new FormData()
      formData.append('file', file)
      formData.append('folder', 'modelConfigs')
      const response = await fetch('/api/admin/model-configs/upload', {
        method: 'POST',
        body: formData,
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || '上传失败')
      updateForm(field, result.url || '')
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : '上传失败' })
    } finally {
      setUploadingField(null)
    }
  }

  const handleDiscoverModels = async () => {
    try {
      const urls = discoverUrls
        .split(/\n|,/)
        .map(item => item.trim())
        .filter(Boolean)
      if (urls.length === 0) {
        setMessage({ type: 'error', text: '请先输入至少一个模型地址' })
        return
      }
      setDiscovering(true)
      setMessage(null)
      const response = await fetch('/api/admin/model-configs/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, apiKey: discoverApiKey }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || '自动拉取模型失败')
      setDiscoveredModels((result.models || []).map((item: Omit<DiscoveredModel, 'selected'>) => ({ ...item, selected: true })))
      setMessage({ type: 'success', text: `已拉取 ${result.models?.length || 0} 个模型，可勾选后加入配置` })
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : '自动拉取模型失败' })
    } finally {
      setDiscovering(false)
    }
  }

  const handleAddDiscovered = async () => {
    const selected = discoveredModels.filter(item => item.selected)
    if (selected.length === 0) {
      setMessage({ type: 'error', text: '请先勾选要加入的模型' })
      return
    }

    try {
      setSaving(true)
      for (const item of selected) {
        const response = await fetch('/api/admin/model-configs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: item.id,
            name: item.name,
            type: item.type,
            protocol: item.protocol,
            enabled: true,
            configured: true,
            apiBaseUrl: item.sourceUrl,
            apiKey: discoverApiKey,
            modelName: item.modelName,
            description: item.description,
            image: '',
            homepageCover: '',
            tags: '',
            useI2i: item.type !== 'video',
            useT2i: item.type !== 'video',
            maxImages: 0,
            requiresLogin: false,
            isRecommended: false,
            defaultTextOrder: null,
            sortOrder: 0,
            config: '{}',
          }),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error || `加入模型 ${item.id} 失败`)
      }
      setMessage({ type: 'success', text: '已将选中的模型加入配置' })
      await fetchModelConfigs()
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : '加入模型失败' })
    } finally {
      setSaving(false)
    }
  }

  const submitForm = async () => {
    try {
      setSaving(true)
      setMessage(null)
      JSON.parse(form.config || '{}')
      const payload = {
        ...form,
        maxImages: numberOrNull(form.maxImages) ?? 0,
        cost: numberOrNull(form.cost),
        normalSteps: numberOrNull(form.normalSteps),
        highSteps: numberOrNull(form.highSteps),
        normalResolutionPixels: numberOrNull(form.normalResolutionPixels),
        highResolutionPixels: numberOrNull(form.highResolutionPixels),
        defaultVideoSeconds: numberOrNull(form.defaultVideoSeconds),
        minVideoSeconds: numberOrNull(form.minVideoSeconds),
        maxVideoSeconds: numberOrNull(form.maxVideoSeconds),
        maxReferenceImages: numberOrNull(form.maxReferenceImages),
        sortOrder: numberOrNull(form.sortOrder) ?? 0,
        tags: form.tags,
        allowedAspectRatios: form.allowedAspectRatios,
        config: form.config,
        defaultTextOrder: form.type === 'text' ? numberOrNull(form.defaultTextOrder) : null,
      }
      const response = await fetch('/api/admin/model-configs', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || '保存模型配置失败')
      setMessage({ type: 'success', text: editingId ? '模型配置已更新' : '模型配置已新增' })
      await fetchModelConfigs()
      if (!editingId) resetForm()
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : '保存模型配置失败' })
    } finally {
      setSaving(false)
    }
  }

  const deleteModel = async (model: AdminModelConfig) => {
    if (!window.confirm(`确认删除模型 ${model.name}？删除后前台不会再显示该模型。`)) return
    try {
      setSaving(true)
      const response = await fetch(`/api/admin/model-configs?id=${encodeURIComponent(model.id)}`, { method: 'DELETE' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || '删除模型配置失败')
      setMessage({ type: 'success', text: '模型配置已删除' })
      if (editingId === model.id) resetForm()
      await fetchModelConfigs()
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : '删除模型配置失败' })
    } finally {
      setSaving(false)
    }
  }

  if (sessionLoading || checkingAdmin || !isAdmin) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-500 mx-auto mb-4"></div>
          <p className="text-gray-600">加载中...</p>
        </div>
      </div>
    )
  }

  const avatarSrc = currentUserAvatar || globalAvatar || (session?.user as ExtendedUser)?.avatar || session?.user?.image || '/images/default-avatar.svg'
  const normalizedAvatarSrc = avatarSrc.startsWith('http') || avatarSrc.startsWith('/') ? avatarSrc : `/${avatarSrc}`

  return (
    <div className="min-h-screen bg-gray-50">
      <AdminSidebar />
      <div className="lg:pl-64 pt-16 lg:pt-0">
        <header className="bg-gradient-to-r from-white to-gray-50 border-b border-orange-200/50 shadow-sm sticky top-0 z-30 lg:static">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between h-16">
              <div>
                <h1 className="text-xl font-bold bg-gradient-to-r from-orange-600 to-amber-600 bg-clip-text text-transparent">模型配置</h1>
                <p className="text-xs text-gray-500">自定义模型协议、调用凭据、展示信息和积分消耗</p>
              </div>
              <div className="flex items-center gap-3 px-4 py-2 bg-white/80 rounded-lg border border-orange-200/50 shadow-sm">
                <Image
                  src={normalizedAvatarSrc}
                  alt="Avatar"
                  width={36}
                  height={36}
                  className="rounded-full border-2 border-orange-400/40 shadow-sm object-cover"
                  unoptimized={normalizedAvatarSrc.startsWith('http')}
                  onError={(event) => {
                    const target = event.target as HTMLImageElement
                    if (!target.src.includes('default-avatar.svg')) target.src = '/images/default-avatar.svg'
                  }}
                />
                <div className="hidden sm:flex flex-col items-start">
                  <span className="text-sm font-medium text-gray-900 leading-tight">{session?.user?.name || session?.user?.email}</span>
                  <span className="text-xs text-orange-600 font-medium">管理员</span>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="p-4 lg:p-8">
          <div className="max-w-7xl mx-auto space-y-6">
            {message && (
              <div className={`rounded-lg border px-4 py-3 text-sm ${message.type === 'success' ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
                {message.text}
              </div>
            )}

            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-4">
              {[
                { label: '模型总数', value: data?.summary.total ?? 0 },
                { label: '已启用', value: data?.summary.enabled ?? 0 },
                { label: '配置完整', value: data?.summary.configured ?? 0 },
                { label: '图片模型', value: data?.summary.image ?? 0 },
                { label: '视频模型', value: data?.summary.video ?? 0 },
                { label: '文本模型', value: data?.summary.text ?? 0 },
              ].map(item => (
                <div key={item.label} className="bg-white rounded-lg shadow-sm border border-gray-200 p-5">
                  <p className="text-sm text-gray-500">{item.label}</p>
                  <p className="mt-2 text-3xl font-bold text-gray-900">{item.value}</p>
                </div>
              ))}
            </section>

            <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-5">
              <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
                <div className="flex flex-wrap gap-2">
                  {[
                    { key: 'all', label: '全部' },
                    { key: 'image', label: '图片模型' },
                    { key: 'video', label: '视频模型' },
                    { key: 'text', label: '文本模型' },
                    { key: 'disabled', label: '未启用' },
                  ].map(tab => (
                    <button
                      key={tab.key}
                      onClick={() => setActiveTab(tab.key as TabKey)}
                      className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${activeTab === tab.key ? 'bg-gradient-to-r from-orange-400 to-amber-400 text-white shadow-sm' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="搜索模型、协议或模型名"
                    className="w-full sm:w-80 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-400 focus:border-transparent outline-none"
                  />
                  <button onClick={resetForm} className="px-4 py-2 bg-orange-500 text-white rounded-lg hover:bg-orange-600 whitespace-nowrap">新增模型</button>
                  <button onClick={fetchModelConfigs} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 whitespace-nowrap">刷新</button>
                </div>
              </div>
            </section>

            <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-5">
              <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-gray-900">自动拉取模型</h2>
                  <p className="mt-1 text-sm text-gray-500">支持多个 OpenAI 兼容模型地址，拉取后可选择要加入的模型，系统会自动识别图片、视频或文本类别。</p>
                </div>
                <button
                  disabled={discovering}
                  onClick={handleDiscoverModels}
                  className="px-4 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800 disabled:opacity-60 whitespace-nowrap"
                >
                  {discovering ? '拉取中...' : '拉取模型'}
                </button>
              </div>
              <div className="mt-4 grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
                <label className="text-sm font-medium text-gray-700">
                  URL 地址
                  <textarea
                    value={discoverUrls}
                    onChange={(event) => setDiscoverUrls(event.target.value)}
                    rows={3}
                    placeholder={"https://api.example.com/v1\nhttps://another.example.com"}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg resize-none"
                  />
                </label>
                <label className="text-sm font-medium text-gray-700">
                  API Key
                  <input
                    value={discoverApiKey}
                    onChange={(event) => setDiscoverApiKey(event.target.value)}
                    placeholder="可为空，加入选中模型时会一并保存"
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
              </div>
              {discoveredModels.length > 0 && (
                <div className="mt-5 rounded-lg border border-gray-200 overflow-hidden">
                  <div className="flex items-center justify-between gap-3 bg-gray-50 px-4 py-3">
                    <p className="text-sm font-medium text-gray-700">已发现 {discoveredModels.length} 个模型</p>
                    <button
                      disabled={saving}
                      onClick={handleAddDiscovered}
                      className="px-3 py-1.5 bg-orange-500 text-white rounded-lg hover:bg-orange-600 text-sm disabled:opacity-60"
                    >
                      加入选中模型
                    </button>
                  </div>
                  <div className="divide-y divide-gray-100 max-h-72 overflow-y-auto">
                    {discoveredModels.map((item, index) => (
                      <label key={`${item.sourceUrl}-${item.id}-${index}`} className="flex items-start gap-3 px-4 py-3 text-sm hover:bg-gray-50">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={item.selected}
                          onChange={(event) => {
                            setDiscoveredModels(current => current.map((model, modelIndex) => (
                              modelIndex === index ? { ...model, selected: event.target.checked } : model
                            )))
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-gray-900 break-all">{item.name}</span>
                            <span className={`px-2 py-0.5 rounded-full text-xs ${item.type === 'image' ? 'bg-blue-50 text-blue-700' : item.type === 'video' ? 'bg-purple-50 text-purple-700' : 'bg-slate-100 text-slate-700'}`}>
                              {item.type === 'image' ? '图片' : item.type === 'video' ? '视频' : '文本'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-700">{item.protocol}</span>
                          </div>
                          <p className="mt-1 text-xs text-gray-500 break-all">{item.sourceUrl}</p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <div className="grid grid-cols-1 2xl:grid-cols-[1fr_520px] gap-6 items-start">
              <section className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
                {loading ? (
                  <div className="p-12 text-center">
                    <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-orange-500 mx-auto mb-4"></div>
                    <p className="text-gray-500">正在加载模型配置...</p>
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {filteredModels.map(model => (
                      <div key={model.id} className={`p-5 ${editingId === model.id ? 'bg-orange-50/40' : ''}`}>
                        <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="text-lg font-semibold text-gray-900">{model.name}</h2>
                              <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${model.type === 'image' ? 'bg-blue-50 text-blue-700' : model.type === 'video' ? 'bg-purple-50 text-purple-700' : 'bg-slate-100 text-slate-700'}`}>
                                {model.type === 'image' ? '图片' : model.type === 'video' ? '视频' : '文本'}
                              </span>
                              <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${model.enabled ? 'bg-green-50 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                                {model.enabled ? '已启用' : '未启用'}
                              </span>
                              <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${model.configured ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                                {model.configured ? '配置完整' : '配置不完整'}
                              </span>
                              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-700">{model.protocol}</span>
                              {model.type === 'text' && model.defaultTextOrder && (
                                <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-orange-50 text-orange-700">
                                  默认文本路由 {model.defaultTextOrder}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs text-gray-500">{model.id}</p>
                            {model.description && <p className="mt-3 text-sm text-gray-600 line-clamp-2">{model.description}</p>}
                            <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                              <div className="rounded-lg bg-gray-50 border border-gray-100 p-3">
                                <p className="text-xs text-gray-500 mb-1">模型名</p>
                                <p className="text-gray-800 break-words">{model.modelName || '未填写'}</p>
                              </div>
                              <div className="rounded-lg bg-gray-50 border border-gray-100 p-3">
                                <p className="text-xs text-gray-500 mb-1">调用地址</p>
                                <p className="text-gray-800 break-words">{model.apiBaseUrl || '未填写'}</p>
                              </div>
                              <div className="rounded-lg bg-gray-50 border border-gray-100 p-3">
                                <p className="text-xs text-gray-500 mb-1">积分消耗</p>
                                <p className="text-gray-800">{model.cost ?? '未配置'}</p>
                              </div>
                            </div>
                          </div>
                          <div className="flex xl:flex-col gap-2">
                            <button onClick={() => selectModel(model)} className="px-4 py-2 bg-orange-500 text-white rounded-lg hover:bg-orange-600 text-sm">编辑</button>
                            <button disabled={saving} onClick={() => deleteModel(model)} className="px-4 py-2 bg-red-50 text-red-700 rounded-lg hover:bg-red-100 text-sm disabled:opacity-60">删除</button>
                          </div>
                        </div>
                      </div>
                    ))}
                    {filteredModels.length === 0 && <div className="p-12 text-center text-gray-500">没有模型配置。点击“新增模型”开始添加。</div>}
                  </div>
                )}
              </section>

              <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 2xl:sticky 2xl:top-6">
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">{editingId ? '编辑模型' : '新增模型'}</h2>
                    <p className="text-xs text-gray-500 mt-1">API Key 留空表示编辑时保留原密钥</p>
                  </div>
                  {editingId && <button onClick={resetForm} className="text-sm text-gray-600 hover:text-gray-900">取消编辑</button>}
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="text-sm font-medium text-gray-700">
                      模型 ID
                      <input disabled={!!editingId} value={form.id} onChange={(event) => updateForm('id', event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg disabled:bg-gray-100" />
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      模型名称
                      <input value={form.name} onChange={(event) => updateForm('name', event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      类型
                      <select
                        value={form.type}
                        onChange={(event) => {
                          const nextType = event.target.value as 'image' | 'video' | 'text'
                          updateForm('type', nextType)
                          updateForm('protocol', nextType === 'image' ? 'openai-images' : nextType === 'video' ? 'seedance-video' : 'openai-chat')
                        }}
                        className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                      >
                        <option value="image">图片模型</option>
                        <option value="video">视频模型</option>
                        <option value="text">文本模型</option>
                      </select>
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      协议
                      <select value={form.protocol} onChange={(event) => updateForm('protocol', event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg">
                        {protocolOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      ['enabled', '启用'],
                      ['configured', '配置完成'],
                      ['requiresLogin', '需要登录'],
                      ['isRecommended', '推荐'],
                    ].map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2 text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                        <input type="checkbox" checked={Boolean(form[key as keyof FormState])} onChange={(event) => updateForm(key as keyof FormState, event.target.checked as never)} />
                        {label}
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    <label className="text-sm font-medium text-gray-700">
                      API Base URL
                      <input value={form.apiBaseUrl} onChange={(event) => updateForm('apiBaseUrl', event.target.value)} placeholder="https://api.example.com" className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      API Key
                      <input value={form.apiKey} onChange={(event) => updateForm('apiKey', event.target.value)} placeholder="编辑时留空保留原密钥" className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      实际模型名
                      <input value={form.modelName} onChange={(event) => updateForm('modelName', event.target.value)} placeholder="gpt-image-2 / gemini-3.1-flash-image-preview" className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="text-sm font-medium text-gray-700">
                      封面图
                      <div className="mt-1 flex gap-2">
                        <input value={form.image} onChange={(event) => updateForm('image', event.target.value)} className="min-w-0 flex-1 px-3 py-2 border border-gray-300 rounded-lg" />
                        <label className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 cursor-pointer whitespace-nowrap">
                          {uploadingField === 'image' ? '上传中' : '上传'}
                          <input type="file" accept="image/*" className="hidden" onChange={(event) => handleUploadField('image', event.target.files?.[0] || null)} />
                        </label>
                        {form.image && <button type="button" onClick={() => updateForm('image', '')} className="px-3 py-2 bg-red-50 text-red-700 rounded-lg">清空</button>}
                      </div>
                      {form.image && <img src={form.image} alt="封面图预览" className="mt-2 h-16 w-28 object-cover rounded-lg border border-gray-200" />}
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      首页封面
                      <div className="mt-1 flex gap-2">
                        <input value={form.homepageCover} onChange={(event) => updateForm('homepageCover', event.target.value)} className="min-w-0 flex-1 px-3 py-2 border border-gray-300 rounded-lg" />
                        <label className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 cursor-pointer whitespace-nowrap">
                          {uploadingField === 'homepageCover' ? '上传中' : '上传'}
                          <input type="file" accept="image/*" className="hidden" onChange={(event) => handleUploadField('homepageCover', event.target.files?.[0] || null)} />
                        </label>
                        {form.homepageCover && <button type="button" onClick={() => updateForm('homepageCover', '')} className="px-3 py-2 bg-red-50 text-red-700 rounded-lg">清空</button>}
                      </div>
                      {form.homepageCover && <img src={form.homepageCover} alt="首页封面预览" className="mt-2 h-16 w-28 object-cover rounded-lg border border-gray-200" />}
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      标签
                      <input value={form.tags} onChange={(event) => updateForm('tags', event.target.value)} placeholder="chineseSupport, realisticStyle" className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                    </label>
                    <label className="text-sm font-medium text-gray-700">
                      积分消耗
                      <input type="number" min="0" value={form.cost} onChange={(event) => updateForm('cost', event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                    </label>
                  </div>

                  {form.type === 'image' ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <label className="flex items-center gap-2 text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                        <input type="checkbox" checked={form.useT2i} onChange={(event) => updateForm('useT2i', event.target.checked)} />
                        文生图
                      </label>
                      <label className="flex items-center gap-2 text-sm text-gray-700 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                        <input type="checkbox" checked={form.useI2i} onChange={(event) => updateForm('useI2i', event.target.checked)} />
                        图生图
                      </label>
                      <label className="text-sm font-medium text-gray-700">
                        参考图数
                        <input type="number" min="0" value={form.maxImages} onChange={(event) => updateForm('maxImages', event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                      </label>
                    </div>
                  ) : form.type === 'video' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="text-sm font-medium text-gray-700">
                        视频模式
                        <select value={form.mode} onChange={(event) => updateForm('mode', event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg">
                          <option value="text-to-video">文生视频</option>
                          <option value="image-to-video">图生视频</option>
                          <option value="reference-to-video">参考生视频</option>
                          <option value="video-edit">视频编辑</option>
                        </select>
                      </label>
                      <label className="text-sm font-medium text-gray-700">
                        支持比例
                        <input value={form.allowedAspectRatios} onChange={(event) => updateForm('allowedAspectRatios', event.target.value)} placeholder="16:9, 9:16, 1:1" className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                      </label>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-600 space-y-3">
                      <p>文本模型用于提示词优化，采用 OpenAI Chat 兼容协议，填写 API Base URL 和实际模型名后即可生效。</p>
                      <label className="block font-medium text-slate-700">
                        默认文本路由顺序
                        <select
                          value={form.defaultTextOrder}
                          onChange={(event) => updateForm('defaultTextOrder', event.target.value)}
                          className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="">不指定</option>
                          <option value="1">第 1 优先级</option>
                          <option value="2">第 2 优先级</option>
                          <option value="3">第 3 优先级</option>
                        </select>
                      </label>
                      <p className="text-xs text-slate-500">提示词优化会按 1 到 3 的顺序请求，失败后自动切到下一个模型。</p>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <input value={form.normalSteps} onChange={(event) => updateForm('normalSteps', event.target.value)} placeholder="普通步数" className="px-3 py-2 border border-gray-300 rounded-lg" />
                    <input value={form.highSteps} onChange={(event) => updateForm('highSteps', event.target.value)} placeholder="高质量步数" className="px-3 py-2 border border-gray-300 rounded-lg" />
                    <input value={form.normalResolutionPixels} onChange={(event) => updateForm('normalResolutionPixels', event.target.value)} placeholder="普通像素阈值" className="px-3 py-2 border border-gray-300 rounded-lg" />
                    <input value={form.highResolutionPixels} onChange={(event) => updateForm('highResolutionPixels', event.target.value)} placeholder="高像素阈值" className="px-3 py-2 border border-gray-300 rounded-lg" />
                  </div>

                  <label className="text-sm font-medium text-gray-700 block">
                    模型描述
                    <textarea value={form.description} onChange={(event) => updateForm('description', event.target.value)} rows={3} className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg" />
                  </label>

                  <label className="text-sm font-medium text-gray-700 block">
                    高级配置 JSON
                    <textarea value={form.config} onChange={(event) => updateForm('config', event.target.value)} rows={6} className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg font-mono text-xs" />
                  </label>

                  <button disabled={saving} onClick={submitForm} className="w-full px-4 py-3 bg-gradient-to-r from-orange-400 to-amber-400 text-white font-semibold rounded-lg hover:from-orange-500 hover:to-amber-500 disabled:opacity-60">
                    {saving ? '保存中...' : editingId ? '保存修改' : '新增模型'}
                  </button>
                </div>
              </section>
            </div>

            <section className="bg-white rounded-lg shadow-sm border border-gray-200 p-5">
              <h2 className="text-lg font-semibold text-gray-900">已有配置位置</h2>
              <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm text-gray-600">
                <p>自定义模型配置：model_configs 表</p>
                <p>后台管理 API：src/app/api/admin/model-configs/route.ts</p>
                <p>前台图片模型 API：src/app/api/models/route.ts</p>
                <p>前台视频模型 API：src/app/api/video-models/route.ts</p>
                <p>图片生成协议适配：src/utils/customImageModelApi.ts</p>
                <p>历史默认模型定义仍在 src/utils/modelConfig.ts 与 src/utils/videoModelConfig.ts，仅作为旧生成逻辑兼容，不再自动展示。</p>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  )
}
