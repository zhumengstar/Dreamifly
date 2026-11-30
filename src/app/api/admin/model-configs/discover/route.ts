import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { user } from '@/db/schema'
import { type ModelProtocol } from '@/utils/modelConfigStore'

export const dynamic = 'force-dynamic'

type DiscoverType = 'image' | 'video' | 'text'

type DiscoveredModel = {
  sourceUrl: string
  id: string
  name: string
  type: DiscoverType
  protocol: ModelProtocol
  modelName: string
  description: string
}

async function requireAdmin() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) {
    return { error: NextResponse.json({ error: '未授权，请先登录' }, { status: 401 }) }
  }

  const currentUser = await db.select().from(user).where(eq(user.id, session.user.id)).limit(1)
  if (currentUser.length === 0 || !currentUser[0].isAdmin) {
    return { error: NextResponse.json({ error: '无权限访问，需要管理员权限' }, { status: 403 }) }
  }

  return { session }
}

function normalizeUrl(url: string) {
  return url.trim().replace(/\/+$/, '')
}

function classifyModel(id: string, name: string, endpointTypes: string[] = []): { type: DiscoverType; protocol: ModelProtocol } {
  const target = `${id} ${name}`.toLowerCase()
  const endpoints = endpointTypes.map(item => item.toLowerCase())
  const hasImageEndpoint = endpoints.some(item => /(image-generation|image-edit|images)/.test(item))
  const hasVideoEndpoint = endpoints.some(item => /(video-generation|video-edit|videos)/.test(item))
  const textOnlyEndpoint = endpoints.length > 0 && !hasImageEndpoint && !hasVideoEndpoint

  if (hasVideoEndpoint) {
    if (/wan/.test(target)) return { type: 'video', protocol: 'wan-comfy-video' }
    if (/grok/.test(target)) return { type: 'video', protocol: 'grok-video' }
    if (/happyhorse/.test(target)) return { type: 'video', protocol: 'happyhorse-video' }
    return { type: 'video', protocol: 'seedance-video' }
  }

  if (hasImageEndpoint) {
    if (/gemini|banana/.test(target)) return { type: 'image', protocol: 'gemini-image' }
    if (/comfyui/.test(target)) return { type: 'image', protocol: 'comfyui' }
    if (/grok/.test(target)) return { type: 'image', protocol: 'grok-image' }
    return { type: 'image', protocol: 'openai-images' }
  }

  if (textOnlyEndpoint) {
    return { type: 'text', protocol: 'openai-chat' }
  }

  if (/(video|veo|seedance|wan|kling|sora|runway|luma|pika|grok-vid|movie)/.test(target)) {
    if (/wan/.test(target)) return { type: 'video', protocol: 'wan-comfy-video' }
    if (/grok/.test(target)) return { type: 'video', protocol: 'grok-video' }
    if (/happyhorse/.test(target)) return { type: 'video', protocol: 'happyhorse-video' }
    return { type: 'video', protocol: 'seedance-video' }
  }

  if (/(image|img|flux|sdxl|stable-diffusion|qwen-image|gpt-image|dall|banana|midjourney|nano-banana|grok-image|hunyuan|hidream)/.test(target)) {
    if (/gemini|banana/.test(target)) return { type: 'image', protocol: 'gemini-image' }
    if (/comfyui/.test(target)) return { type: 'image', protocol: 'comfyui' }
    if (/grok/.test(target)) return { type: 'image', protocol: 'grok-image' }
    return { type: 'image', protocol: 'openai-images' }
  }

  return { type: 'text', protocol: 'openai-chat' }
}

async function fetchModelsFromUrl(sourceUrl: string, apiKey?: string) {
  const base = normalizeUrl(sourceUrl)
  const candidates = [
    `${base}/models`,
    `${base}/v1/models`,
  ]
  const headers: Record<string, string> = {}
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`
  }

  for (const url of candidates) {
    try {
      const response = await fetch(url, { headers, cache: 'no-store' })
      if (!response.ok) continue
      const data = await response.json() as { data?: Array<{ id?: string; supported_endpoint_types?: string[] }> }
      const rows = Array.isArray(data.data) ? data.data : []
      const discovered = rows
        .map((item): DiscoveredModel | null => {
          const id = typeof item.id === 'string' ? item.id.trim() : ''
          if (!id) return null
          const classified = classifyModel(id, id, Array.isArray(item.supported_endpoint_types) ? item.supported_endpoint_types : [])
          return {
            sourceUrl: base,
            id,
            name: id,
            type: classified.type,
            protocol: classified.protocol,
            modelName: id,
            description: `自动发现自 ${base}`,
          }
        })
        .filter((item): item is DiscoveredModel => Boolean(item))

      if (discovered.length > 0) {
        return discovered
      }
    } catch (error) {
      console.warn('discover models failed:', url, error)
    }
  }

  return []
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin()
    if ('error' in admin) return admin.error

    const body = await request.json()
    const urls = Array.isArray(body.urls)
      ? body.urls.map((item: unknown) => String(item).trim()).filter(Boolean)
      : typeof body.url === 'string'
        ? body.url.split('\n').map((item: string) => item.trim()).filter(Boolean)
        : []
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey : ''

    if (urls.length === 0) {
      return NextResponse.json({ error: '请先输入至少一个 URL' }, { status: 400 })
    }

    const discovered: DiscoveredModel[] = []
    for (const url of urls) {
      const items = await fetchModelsFromUrl(url, apiKey)
      discovered.push(...items)
    }

    return NextResponse.json({ models: discovered })
  } catch (error) {
    console.error('Error discovering model configs:', error)
    return NextResponse.json({ error: '自动拉取模型失败' }, { status: 500 })
  }
}
