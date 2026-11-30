import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { and, asc, eq, ne } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { modelConfigs, user } from '@/db/schema'
import {
  MODEL_PROTOCOL_OPTIONS,
  isModelConfigReady,
  isSupportedProtocol,
  toAdminModel,
} from '@/utils/modelConfigStore'

export const dynamic = 'force-dynamic'

type ModelType = 'image' | 'video' | 'text'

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

function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map(item => String(item).trim()).filter(Boolean)
  }
  if (typeof value === 'string') {
    return value.split(',').map(item => item.trim()).filter(Boolean)
  }
  return []
}

function parseConfig(value: unknown): Record<string, unknown> {
  if (!value) return {}
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return {}
    const parsed = JSON.parse(trimmed)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('高级配置必须是 JSON 对象')
    }
    return parsed as Record<string, unknown>
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  throw new Error('高级配置必须是 JSON 对象')
}

function parseNullableInt(value: unknown, fieldName: string): number | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  const next = Number(value)
  if (!Number.isInteger(next) || next < 0) {
    throw new Error(`${fieldName} 必须是大于等于 0 的整数`)
  }
  return next
}

function parseDefaultTextOrder(value: unknown): number | null | undefined {
  const parsed = parseNullableInt(value, '默认文本路由顺序')
  if (parsed === undefined || parsed === null) return parsed
  if (parsed < 1 || parsed > 3) {
    throw new Error('默认文本路由顺序只能是 1、2、3，最多指定三个文本模型')
  }
  return parsed
}

function parseBoolean(value: unknown, fallback = false): boolean {
  if (value === undefined) return fallback
  return value === true || value === 'true'
}

function validateCore(body: Record<string, unknown>, isCreate: boolean) {
  const id = typeof body.id === 'string' ? body.id.trim() : ''
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const type = body.type === 'video' ? 'video' : body.type === 'image' ? 'image' : body.type === 'text' ? 'text' : ''
  const protocol = typeof body.protocol === 'string' ? body.protocol.trim() : ''

  if (isCreate && !/^[a-zA-Z0-9._:-]{2,100}$/.test(id)) {
    throw new Error('模型 ID 只能包含字母、数字、点、下划线、冒号和短横线，长度 2-100')
  }
  if ((isCreate || body.name !== undefined) && !name) {
    throw new Error('模型名称不能为空')
  }
  if ((isCreate || body.type !== undefined) && type !== 'image' && type !== 'video' && type !== 'text') {
    throw new Error('模型类型必须是 image、video 或 text')
  }
  if ((isCreate || body.protocol !== undefined) && !isSupportedProtocol(protocol)) {
    throw new Error('不支持的模型协议')
  }

  const option = MODEL_PROTOCOL_OPTIONS.find(item => item.value === protocol)
  if (option && option.type !== 'both' && type && option.type !== type) {
    throw new Error('协议和模型类型不匹配')
  }

  return { id, name, type: type as ModelType, protocol }
}

function buildModelValues(body: Record<string, unknown>, isCreate: boolean, existingApiKey?: string | null) {
  const core = validateCore(body, isCreate)
  const config = parseConfig(body.config)
  const apiKeyInput = typeof body.apiKey === 'string' ? body.apiKey : undefined
  const keepExistingApiKey = !isCreate && (apiKeyInput === undefined || apiKeyInput.trim() === '')
  const apiKey = keepExistingApiKey ? existingApiKey : (apiKeyInput?.trim() || null)
  const defaultTextOrder = parseDefaultTextOrder(body.defaultTextOrder)

  if (defaultTextOrder !== undefined && defaultTextOrder !== null && core.type !== 'text') {
    throw new Error('只有文本模型可以指定默认文本路由顺序')
  }

  return {
    ...(isCreate ? { id: core.id } : {}),
    ...(body.name !== undefined || isCreate ? { name: core.name } : {}),
    ...(body.type !== undefined || isCreate ? { type: core.type } : {}),
    ...(body.protocol !== undefined || isCreate ? { protocol: core.protocol } : {}),
    provider: typeof body.provider === 'string' ? body.provider.trim() || null : null,
    enabled: parseBoolean(body.enabled, true),
    configured: parseBoolean(body.configured, true),
    apiBaseUrl: typeof body.apiBaseUrl === 'string' ? body.apiBaseUrl.trim() || null : null,
    apiKey,
    modelName: typeof body.modelName === 'string' ? body.modelName.trim() || null : null,
    description: typeof body.description === 'string' ? body.description.trim() || null : null,
    image: typeof body.image === 'string' ? body.image.trim() || null : null,
    homepageCover: typeof body.homepageCover === 'string' ? body.homepageCover.trim() || null : null,
    tags: parseStringArray(body.tags),
    useI2i: parseBoolean(body.useI2i, false),
    useT2i: parseBoolean(body.useT2i, true),
    maxImages: parseNullableInt(body.maxImages, '最大参考图数量') ?? 0,
    requiresLogin: parseBoolean(body.requiresLogin, false),
    isRecommended: parseBoolean(body.isRecommended, false),
    cost: parseNullableInt(body.cost, '积分消耗') ?? null,
    normalSteps: parseNullableInt(body.normalSteps, '普通步数') ?? null,
    highSteps: parseNullableInt(body.highSteps, '高质量步数') ?? null,
    normalResolutionPixels: parseNullableInt(body.normalResolutionPixels, '普通分辨率像素') ?? null,
    highResolutionPixels: parseNullableInt(body.highResolutionPixels, '高分辨率像素') ?? null,
    mode: typeof body.mode === 'string' ? body.mode.trim() || null : null,
    defaultVideoSeconds: parseNullableInt(body.defaultVideoSeconds, '默认视频秒数') ?? null,
    minVideoSeconds: parseNullableInt(body.minVideoSeconds, '最短视频秒数') ?? null,
    maxVideoSeconds: parseNullableInt(body.maxVideoSeconds, '最长视频秒数') ?? null,
    maxReferenceImages: parseNullableInt(body.maxReferenceImages, '最大参考图数量') ?? null,
    allowedAspectRatios: parseStringArray(body.allowedAspectRatios),
    config,
    defaultTextOrder: core.type === 'text' ? (defaultTextOrder ?? null) : null,
    sortOrder: parseNullableInt(body.sortOrder, '排序') ?? 0,
    updatedAt: new Date(),
  }
}

async function ensureDefaultTextOrderAvailable(order: number | null | undefined, currentId?: string) {
  if (order === undefined || order === null) return

  const conditions = [
    eq(modelConfigs.type, 'text'),
    eq(modelConfigs.defaultTextOrder, order),
  ]
  if (currentId) {
    conditions.push(ne(modelConfigs.id, currentId))
  }

  const existing = await db
    .select({ id: modelConfigs.id, name: modelConfigs.name })
    .from(modelConfigs)
    .where(and(...conditions))
    .limit(1)

  if (existing[0]) {
    throw new Error(`默认文本路由顺序 ${order} 已被 ${existing[0].name} 使用`)
  }
}

export async function GET() {
  try {
    const admin = await requireAdmin()
    if ('error' in admin) return admin.error

    const rows = await db.select().from(modelConfigs).orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.name))
    const models = rows.map(toAdminModel)

    return NextResponse.json({
      models,
      summary: {
        total: models.length,
        configured: rows.filter(row => isModelConfigReady(row)).length,
        enabled: rows.filter(row => row.enabled).length,
        image: rows.filter(row => row.type === 'image').length,
        video: rows.filter(row => row.type === 'video').length,
        text: rows.filter(row => row.type === 'text').length,
      },
      protocolOptions: MODEL_PROTOCOL_OPTIONS,
      sources: {
        modelConfigs: 'model_configs 表',
        publicModelApis: ['/api/models', '/api/video-models'],
        generationAdapters: ['openai-images', 'gemini-image', 'comfyui', 'openai-chat'],
      },
    })
  } catch (error) {
    console.error('Error fetching admin model configs:', error)
    return NextResponse.json({ error: '获取模型配置失败' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin()
    if ('error' in admin) return admin.error

    const body = await request.json()
    const values = buildModelValues(body, true)
    await ensureDefaultTextOrderAvailable(values.defaultTextOrder)

    await db.insert(modelConfigs).values(values as typeof modelConfigs.$inferInsert)

    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : '新增模型配置失败'
    console.error('Error creating admin model config:', error)
    const status = message.includes('duplicate') || message.includes('唯一') ? 409 : 400
    return NextResponse.json({ error: message }, { status })
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await requireAdmin()
    if ('error' in admin) return admin.error

    const body = await request.json()
    const id = typeof body.id === 'string' ? body.id.trim() : ''
    if (!id) {
      return NextResponse.json({ error: '缺少模型 ID' }, { status: 400 })
    }

    const existing = await db.select().from(modelConfigs).where(eq(modelConfigs.id, id)).limit(1)
    if (!existing[0]) {
      return NextResponse.json({ error: '模型配置不存在' }, { status: 404 })
    }

    const values = buildModelValues({ ...body, id }, false, existing[0].apiKey)
    await ensureDefaultTextOrderAvailable(values.defaultTextOrder, id)
    await db.update(modelConfigs).set(values as Partial<typeof modelConfigs.$inferInsert>).where(eq(modelConfigs.id, id))

    return NextResponse.json({ success: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : '更新模型配置失败'
    console.error('Error updating admin model config:', error)
    return NextResponse.json({ error: message }, { status: 400 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const admin = await requireAdmin()
    if ('error' in admin) return admin.error

    const id = request.nextUrl.searchParams.get('id')?.trim()
    if (!id) {
      return NextResponse.json({ error: '缺少模型 ID' }, { status: 400 })
    }

    await db.delete(modelConfigs).where(eq(modelConfigs.id, id))
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Error deleting admin model config:', error)
    return NextResponse.json({ error: '删除模型配置失败' }, { status: 500 })
  }
}
