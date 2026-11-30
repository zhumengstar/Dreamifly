import { asc, eq, and, isNotNull } from 'drizzle-orm'
import { db } from '@/db'
import { modelConfigs } from '@/db/schema'
import { getHomepageAsset } from '@/utils/homepageAssets'
import type { ModelConfig } from '@/utils/modelConfig'
import type { VideoAspectRatioLabel, VideoModelConfig, VideoModelMode } from '@/utils/videoModelConfig'

export type ModelProtocol =
  | 'openai-images'
  | 'openai-chat'
  | 'gemini-image'
  | 'comfyui'
  | 'grok-image'
  | 'seedance-video'
  | 'happyhorse-video'
  | 'grok-video'
  | 'wan-comfy-video'

export const MODEL_PROTOCOL_OPTIONS: Array<{
  value: ModelProtocol
  label: string
  type: 'image' | 'video' | 'text' | 'both'
  description: string
}> = [
  { value: 'openai-images', label: 'OpenAI Images 兼容', type: 'image', description: '兼容 /v1/images/generations 与 /v1/images/edits，适用于 OpenAI、xAI/中转商等图片接口。' },
  { value: 'openai-chat', label: 'OpenAI Chat 兼容', type: 'text', description: '兼容 /v1/chat/completions，适用于提示词优化、文案生成和通用文本模型。' },
  { value: 'gemini-image', label: 'Gemini/BananaRouter 图片', type: 'image', description: '兼容 Gemini generateContent 图片协议。' },
  { value: 'comfyui', label: 'ComfyUI 图片工作流', type: 'image', description: '调用 /prompt，可在高级配置里放 workflow JSON。' },
  { value: 'grok-image', label: 'Grok 图片', type: 'image', description: '保留 Grok 图片协议分类，可用 OpenAI Images 兼容协议接入 xAI 新接口。' },
  { value: 'seedance-video', label: 'Seedance 视频', type: 'video', description: 'Seedance 图生视频协议。' },
  { value: 'happyhorse-video', label: 'HappyHorse 视频', type: 'video', description: 'HappyHorse 文生/图生/参考生视频协议。' },
  { value: 'grok-video', label: 'Grok 视频', type: 'video', description: 'Grok Imagine 视频协议。' },
  { value: 'wan-comfy-video', label: 'Wan/ComfyUI 视频', type: 'video', description: 'Wan ComfyUI 视频工作流协议。' },
]

export type ModelConfigRow = typeof modelConfigs.$inferSelect

export function isSupportedProtocol(value: string): value is ModelProtocol {
  return MODEL_PROTOCOL_OPTIONS.some(option => option.value === value)
}

export function maskSecret(value: string | null | undefined): string {
  if (!value) return ''
  if (value.length <= 8) return '********'
  return `${value.slice(0, 4)}********${value.slice(-4)}`
}

function arrayFromJson(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
}

function configFromJson(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function isModelConfigReady(row: Pick<ModelConfigRow, 'enabled' | 'apiBaseUrl' | 'apiKey' | 'modelName' | 'protocol' | 'configured'>): boolean {
  if (!row.enabled) return false
  if (!row.configured) return false

  if (['openai-images', 'gemini-image', 'openai-chat'].includes(row.protocol)) {
    return Boolean(row.apiBaseUrl?.trim() && row.modelName?.trim())
  }

  if (['comfyui', 'wan-comfy-video'].includes(row.protocol)) {
    return Boolean(row.apiBaseUrl?.trim())
  }

  return Boolean(row.apiBaseUrl?.trim() || row.apiKey?.trim() || row.modelName?.trim())
}

export function toPublicImageModel(row: ModelConfigRow): ModelConfig {
  const fallbackImage = row.image || '/models/homepageModelCover/demo.jpg'
  const homepageCover = row.homepageCover || fallbackImage
  return {
    id: row.id,
    name: row.name,
    image: getHomepageAsset(fallbackImage),
    imageFallback: fallbackImage,
    homepageCover: getHomepageAsset(homepageCover),
    homepageCoverFallback: homepageCover,
    description: row.description || undefined,
    use_i2i: row.useI2i,
    use_t2i: row.useT2i,
    maxImages: row.maxImages,
    tags: arrayFromJson(row.tags),
    isRecommended: row.isRecommended,
    isAvailable: isModelConfigReady(row),
    requiresLogin: row.requiresLogin,
  }
}

export function toPublicVideoModel(row: ModelConfigRow): VideoModelConfig {
  const fallbackImage = row.image || '/images/video-community/video-demo-11.png'
  const homepageCover = row.homepageCover || fallbackImage
  const provider =
    row.protocol === 'happyhorse-video' ? 'happyhorse' :
    row.protocol === 'seedance-video' ? 'seedance' :
    row.protocol === 'grok-video' ? 'grok' :
    'comfy'

  return {
    id: row.id,
    name: row.name,
    description: row.description || undefined,
    image: getHomepageAsset(fallbackImage),
    imageFallback: fallbackImage,
    homepageCover: getHomepageAsset(homepageCover),
    homepageCoverFallback: homepageCover,
    tags: arrayFromJson(row.tags),
    isRecommended: row.isRecommended,
    isAvailable: isModelConfigReady(row),
    provider,
    mode: (row.mode || 'image-to-video') as VideoModelMode,
    defaultVideoSeconds: row.defaultVideoSeconds || undefined,
    minVideoSeconds: row.minVideoSeconds || undefined,
    maxVideoSeconds: row.maxVideoSeconds || undefined,
    maxReferenceImages: row.maxReferenceImages || undefined,
    allowedAspectRatios: arrayFromJson(row.allowedAspectRatios) as VideoAspectRatioLabel[],
  }
}

export function toAdminModel(row: ModelConfigRow) {
  return {
    ...row,
    tags: arrayFromJson(row.tags),
    allowedAspectRatios: arrayFromJson(row.allowedAspectRatios),
    config: configFromJson(row.config),
    apiKeyMasked: maskSecret(row.apiKey),
    apiKey: undefined,
    configured: isModelConfigReady(row),
  }
}

export async function getEnabledImageModelConfigs(): Promise<ModelConfig[]> {
  const rows = await db
    .select()
    .from(modelConfigs)
    .where(and(eq(modelConfigs.type, 'image'), eq(modelConfigs.enabled, true)))
    .orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.name))

  return rows.filter(isModelConfigReady).map(toPublicImageModel)
}

export async function getEnabledImageModelConfigRows(): Promise<ModelConfigRow[]> {
  const rows = await db
    .select()
    .from(modelConfigs)
    .where(and(eq(modelConfigs.type, 'image'), eq(modelConfigs.enabled, true)))
    .orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.name))

  return rows.filter(isModelConfigReady)
}

export async function getEnabledVideoModelConfigs(): Promise<VideoModelConfig[]> {
  const rows = await db
    .select()
    .from(modelConfigs)
    .where(and(eq(modelConfigs.type, 'video'), eq(modelConfigs.enabled, true)))
    .orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.name))

  return rows.filter(isModelConfigReady).map(toPublicVideoModel)
}

export async function getEnabledTextModelConfigs(): Promise<ModelConfigRow[]> {
  const rows = await db
    .select()
    .from(modelConfigs)
    .where(and(eq(modelConfigs.type, 'text'), eq(modelConfigs.enabled, true)))
    .orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.name))

  return rows.filter(isModelConfigReady)
}

export async function getDefaultTextModelConfigs(): Promise<ModelConfigRow[]> {
  const rows = await db
    .select()
    .from(modelConfigs)
    .where(and(
      eq(modelConfigs.type, 'text'),
      eq(modelConfigs.enabled, true),
      isNotNull(modelConfigs.defaultTextOrder)
    ))
    .orderBy(asc(modelConfigs.defaultTextOrder), asc(modelConfigs.sortOrder), asc(modelConfigs.name))

  return rows.filter(isModelConfigReady).slice(0, 3)
}

export async function getPreferredTextModelConfig(): Promise<ModelConfigRow | null> {
  const rows = await getEnabledTextModelConfigs()
  return rows[0] || null
}

export async function getModelConfigById(id: string): Promise<ModelConfigRow | null> {
  const rows = await db.select().from(modelConfigs).where(eq(modelConfigs.id, id)).limit(1)
  return rows[0] || null
}
