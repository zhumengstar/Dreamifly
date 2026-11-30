import { getGptImage2SizeString } from '@/utils/modelConfig'
import type { ModelConfigRow } from '@/utils/modelConfigStore'
import {
  OfficialModelModerationError,
  detectOfficialModelModerationFailure,
} from '@/utils/officialModelModeration'

export interface CustomImageParams {
  prompt: string
  width: number
  height: number
  steps: number
  seed?: number
  batch_size: number
  images?: string[]
  negative_prompt?: string
}

type ImageResponse = {
  data?: Array<{ b64_json?: string; url?: string; image_url?: string; image?: string }>
  images?: string[]
  output?: unknown
  image?: string
  image_url?: string
  url?: string
  b64_json?: string
}

function endpoint(baseUrl: string, path: string): string {
  const trimmedBase = baseUrl.trim().replace(/\/+$/, '')
  const normalizedPath = path.startsWith('/') ? path : `/${path}`

  if (trimmedBase.endsWith('/v1') && normalizedPath.startsWith('/v1/')) {
    return `${trimmedBase}${normalizedPath.slice('/v1'.length)}`
  }

  return `${trimmedBase}${normalizedPath}`
}

function requireField(value: string | null, label: string, modelId: string): string {
  if (!value?.trim()) {
    throw new Error(`${modelId} 缺少 ${label} 配置`)
  }
  return value.trim()
}

function optionalSecret(value: string | null): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

function normalizeBase64Image(image: string): { mimeType: string; data: string } {
  const dataUrlMatch = image.match(/^data:([^;]+);base64,(.+)$/)
  if (dataUrlMatch) {
    return { mimeType: dataUrlMatch[1] || 'image/png', data: dataUrlMatch[2] }
  }
  return { mimeType: 'image/png', data: image.replace(/\s/g, '') }
}

function decodeInputImage(image: string): { buffer: Buffer; mimeType: string } {
  const normalized = normalizeBase64Image(image)
  return { buffer: Buffer.from(normalized.data, 'base64'), mimeType: normalized.mimeType }
}

function asImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (/^data:image\//i.test(trimmed)) return trimmed
  if (/^[A-Za-z0-9+/=\s]+$/.test(trimmed) && trimmed.length > 200) {
    return `data:image/png;base64,${trimmed.replace(/\s/g, '')}`
  }
  return null
}

function findImageUrl(value: unknown, depth = 0): string | null {
  if (depth > 5 || value == null) return null

  const direct = asImageUrl(value)
  if (direct) return direct

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findImageUrl(item, depth + 1)
      if (found) return found
    }
    return null
  }

  if (typeof value === 'object') {
    const objectValue = value as Record<string, unknown>
    const orderedKeys = [
      'b64_json',
      'url',
      'image_url',
      'imageUrl',
      'image',
      'base64',
      'data',
      'images',
      'output',
      'result',
      'artifacts',
    ]

    for (const key of orderedKeys) {
      if (key in objectValue) {
        const found = findImageUrl(objectValue[key], depth + 1)
        if (found) return found
      }
    }

    for (const item of Object.values(objectValue)) {
      const found = findImageUrl(item, depth + 1)
      if (found) return found
    }
  }

  return null
}

async function imageResponseToUrl(data: ImageResponse): Promise<string> {
  const found = findImageUrl(data)
  if (found) return found
  throw new Error('模型接口未返回图片')
}

function parseImageResponse(text: string): ImageResponse {
  const directUrl = asImageUrl(text)
  if (directUrl) return { url: directUrl }

  try {
    return JSON.parse(text) as ImageResponse
  } catch {
    throw new Error(`模型接口返回格式无法识别: ${text.slice(0, 200)}`)
  }
}

function deriveAspectRatio(width: number, height: number): string {
  const candidates: Array<[string, number]> = [
    ['1:1', 1],
    ['4:3', 4 / 3],
    ['3:4', 3 / 4],
    ['16:9', 16 / 9],
    ['9:16', 9 / 16],
  ]
  const ratio = width / height
  return candidates.reduce((best, current) =>
    Math.abs(current[1] - ratio) < Math.abs(best[1] - ratio) ? current : best
  )[0]
}

function deriveImageSize(width: number, height: number): '1K' | '4K' {
  return width * height > 1024 * 1024 * 1.5 ? '4K' : '1K'
}

async function generateOpenAICompatible(row: ModelConfigRow, params: CustomImageParams): Promise<string> {
  const baseUrl = requireField(row.apiBaseUrl, 'API Base URL', row.id)
  const apiKey = optionalSecret(row.apiKey)
  const modelName = requireField(row.modelName, '模型名称', row.id)
  const config = row.config && typeof row.config === 'object' && !Array.isArray(row.config) ? row.config as Record<string, unknown> : {}
  const size = typeof config.size === 'string' && config.size ? config.size : getGptImage2SizeString(params.width, params.height)
  const quality = typeof config.quality === 'string' ? config.quality : undefined
  const responseFormat = typeof config.response_format === 'string' ? config.response_format : undefined
  const extraBody = config.extraBody && typeof config.extraBody === 'object' && !Array.isArray(config.extraBody)
    ? config.extraBody as Record<string, unknown>
    : {}
  const authHeaders: Record<string, string> = apiKey ? { Authorization: `Bearer ${apiKey}` } : {}

  if (params.images?.length) {
    const formData = new FormData()
    formData.append('model', modelName)
    formData.append('prompt', params.negative_prompt ? `${params.prompt}\n\nNegative prompt: ${params.negative_prompt}` : params.prompt)
    formData.append('n', '1')
    formData.append('size', size)
    if (quality) formData.append('quality', quality)
    if (responseFormat) formData.append('response_format', responseFormat)

    params.images.forEach((image, index) => {
      const { buffer, mimeType } = decodeInputImage(image)
      formData.append('image', new Blob([new Uint8Array(buffer)], { type: mimeType }), `input-${index + 1}.png`)
    })

    const response = await fetch(endpoint(baseUrl, '/v1/images/edits'), {
      method: 'POST',
      headers: authHeaders,
      body: formData,
    })
    const text = await response.text()
    if (!response.ok) {
      if (detectOfficialModelModerationFailure(text)) throw new OfficialModelModerationError()
      throw new Error(`${row.id} 图片编辑接口失败 (${response.status}): ${text}`)
    }
    return imageResponseToUrl(parseImageResponse(text))
  }

  const response = await fetch(endpoint(baseUrl, '/v1/images/generations'), {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: modelName,
      prompt: params.negative_prompt ? `${params.prompt}\n\nNegative prompt: ${params.negative_prompt}` : params.prompt,
      n: 1,
      size,
      ...extraBody,
      ...(quality ? { quality } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
    }),
  })
  const text = await response.text()
  if (!response.ok) {
    if (detectOfficialModelModerationFailure(text)) throw new OfficialModelModerationError()
    throw new Error(`${row.id} 图片生成接口失败 (${response.status}): ${text}`)
  }
  return imageResponseToUrl(parseImageResponse(text))
}

async function generateGeminiImage(row: ModelConfigRow, params: CustomImageParams): Promise<string> {
  const baseUrl = requireField(row.apiBaseUrl, 'API Base URL', row.id)
  const apiKey = requireField(row.apiKey, 'API Key', row.id)
  const modelName = requireField(row.modelName, '模型名称', row.id)
  const parts: Array<Record<string, unknown>> = [
    { text: params.negative_prompt ? `${params.prompt}\n\nNegative prompt: ${params.negative_prompt}` : params.prompt },
  ]

  for (const image of params.images ?? []) {
    const { mimeType, data } = normalizeBase64Image(image)
    parts.push({ inlineData: { mimeType, data } })
  }

  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseModalities: ['IMAGE'],
      imageConfig: {
        aspectRatio: deriveAspectRatio(params.width, params.height),
        imageSize: deriveImageSize(params.width, params.height),
      },
    },
  }
  if (params.seed !== undefined) {
    body.generationConfig = { ...(body.generationConfig as Record<string, unknown>), seed: params.seed }
  }

  const response = await fetch(endpoint(baseUrl, `/v1beta/models/${encodeURIComponent(modelName)}:generateContent`), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) {
    if (detectOfficialModelModerationFailure(text)) throw new OfficialModelModerationError()
    throw new Error(`${row.id} Gemini 图片接口失败 (${response.status}): ${text}`)
  }

  const data = JSON.parse(text)
  const partsOut = data?.candidates?.flatMap((candidate: any) => candidate?.content?.parts ?? []) ?? []
  for (const part of partsOut) {
    const inlineData = part.inlineData || part.inline_data
    const imageData = inlineData?.data
    if (imageData) {
      const mimeType = inlineData.mimeType || inlineData.mime_type || 'image/png'
      return `data:${mimeType};base64,${imageData}`
    }
    const fileUri = part.fileData?.fileUri || part.file_data?.file_uri
    if (fileUri) return fileUri
  }
  throw new Error(`${row.id} Gemini 图片接口未返回图片`)
}

function replacePlaceholders(value: unknown, params: CustomImageParams): unknown {
  if (typeof value === 'string') {
    const firstImage = params.images?.[0] || ''
    return value
      .replaceAll('{prompt}', params.prompt)
      .replaceAll('{negative_prompt}', params.negative_prompt || '')
      .replaceAll('{width}', String(params.width))
      .replaceAll('{height}', String(params.height))
      .replaceAll('{steps}', String(params.steps))
      .replaceAll('{seed}', String(params.seed ?? Date.now()))
      .replaceAll('{image_1}', firstImage)
  }
  if (Array.isArray(value)) return value.map(item => replacePlaceholders(item, params))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replacePlaceholders(item, params)]))
  }
  return value
}

async function generateComfyImage(row: ModelConfigRow, params: CustomImageParams): Promise<string> {
  const baseUrl = requireField(row.apiBaseUrl, 'API Base URL', row.id)
  const config = row.config && typeof row.config === 'object' && !Array.isArray(row.config) ? row.config as Record<string, unknown> : {}
  const workflow = config.workflow ? replacePlaceholders(config.workflow, params) : {
    prompt: params.prompt,
    negative_prompt: params.negative_prompt,
    width: params.width,
    height: params.height,
    steps: params.steps,
    seed: params.seed,
    batch_size: params.batch_size,
    model: row.modelName || row.id,
    images: params.images || [],
  }

  const response = await fetch(endpoint(baseUrl, '/prompt'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow }),
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`${row.id} ComfyUI 接口失败 (${response.status}): ${text}`)
  }
  return imageResponseToUrl(parseImageResponse(text))
}

export async function generateCustomImage(row: ModelConfigRow, params: CustomImageParams): Promise<string> {
  if (row.protocol === 'openai-images') return generateOpenAICompatible(row, params)
  if (row.protocol === 'gemini-image') return generateGeminiImage(row, params)
  if (row.protocol === 'comfyui') return generateComfyImage(row, params)
  throw new Error(`${row.id} 的协议 ${row.protocol} 暂不支持图片生成`)
}
