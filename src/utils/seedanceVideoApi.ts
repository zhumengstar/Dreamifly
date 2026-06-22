export type SeedanceAspectRatio = '16:9' | '9:16' | '3:2' | '2:3' | '1:1' | '4:3' | '3:4'
export type SeedanceResolution = '720p' | '1080p'

type SeedanceTaskStatus = 'queued' | 'pending' | 'running' | 'processing' | 'SUCCESS' | 'SUCCEEDED' | 'succeeded' | 'failed' | 'FAILED' | 'canceled' | 'CANCELED'

interface SeedanceSubmitResponse {
  id?: string
  task_id?: string
  status?: SeedanceTaskStatus
  error?: unknown
  message?: string
}

interface SeedancePollResponse {
  code?: string
  message?: string
  status?: SeedanceTaskStatus
  result_url?: string
  video_url?: string
  data?: {
    task_id?: string
    status?: SeedanceTaskStatus
    result_url?: string
    video_url?: string
    message?: string
    data?: {
      status?: SeedanceTaskStatus
      result_url?: string
      video_url?: string
      content?: {
        video_url?: string
      }
      duration?: number
    }
  }
}

const DEFAULT_BASE_URL = 'http://8.138.181.181:3000'
const DEFAULT_POLL_INTERVAL_MS = 10_000
const DEFAULT_TIMEOUT_MS = 900_000
const REQUEST_TIMEOUT_MS = 120_000

function readEnv(name: string): string {
  return process.env[name]?.trim() || ''
}

function getSeedanceBaseUrl(explicitBaseUrl?: string): string {
  const raw = explicitBaseUrl?.trim() || readEnv('SEEDANCE_VIDEO_API_URL') || DEFAULT_BASE_URL
  return raw.replace(/\/+$/, '').replace(/\/v1$/, '')
}

function getSeedanceApiKey(explicitApiKey?: string): string {
  return explicitApiKey?.trim() || readEnv('SEEDANCE_VIDEO_API_KEY')
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timeoutId)
  }
}

function normalizeImageDataUrl(image: string): string {
  if (image.startsWith('data:')) return image
  return `data:image/jpeg;base64,${image}`
}

function extractVideoUrl(data: SeedancePollResponse): string | null {
  return data.result_url ||
    data.video_url ||
    data.data?.result_url ||
    data.data?.video_url ||
    data.data?.data?.result_url ||
    data.data?.data?.video_url ||
    data.data?.data?.content?.video_url ||
    null
}

function extractStatus(data: SeedancePollResponse): string {
  return String(data.data?.data?.status || data.data?.status || data.status || '').toLowerCase()
}

export async function callSeedanceVideo(params: {
  apiUrl?: string
  apiKey?: string
  model?: string
  promptText: string
  imageBase64DataUrl: string
  durationSeconds?: number
  ratio?: SeedanceAspectRatio
  resolution?: SeedanceResolution
  watermark?: boolean
  pollIntervalMs?: number
  timeoutMs?: number
}): Promise<{ videoUrl: string; taskId: string; durationSeconds?: number }> {
  const baseUrl = getSeedanceBaseUrl(params.apiUrl)
  const apiKey = getSeedanceApiKey(params.apiKey)
  if (!apiKey) {
    throw new Error('Seedance video API key is not configured. Set SEEDANCE_VIDEO_API_KEY.')
  }

  const submitUrl = `${baseUrl}/v1/video/generations`
  const duration = Math.min(15, Math.max(3, Math.round(params.durationSeconds || 5)))
  const body = {
    model: params.model || 'doubao-seedance-2-0-260128',
    prompt: params.promptText,
    image: normalizeImageDataUrl(params.imageBase64DataUrl),
    duration,
    ratio: params.ratio || '9:16',
    resolution: params.resolution || '720p',
    watermark: params.watermark ?? false,
  }

  const createResponse = await fetchWithTimeout(submitUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  }, REQUEST_TIMEOUT_MS)

  const createText = await createResponse.text()
  let createData: SeedanceSubmitResponse = {}
  try {
    createData = JSON.parse(createText) as SeedanceSubmitResponse
  } catch {
    createData = { message: createText }
  }

  if (!createResponse.ok) {
    throw new Error(`Seedance task creation failed (${createResponse.status}): ${createData.message || createText || createResponse.statusText}`)
  }

  const taskId = createData.task_id || createData.id
  if (!taskId) {
    throw new Error('Seedance task creation did not return task_id')
  }

  const pollUrl = `${baseUrl}/v1/video/generations/${encodeURIComponent(taskId)}`
  const startedAt = Date.now()
  const pollIntervalMs = params.pollIntervalMs || DEFAULT_POLL_INTERVAL_MS
  const timeoutMs = params.timeoutMs || DEFAULT_TIMEOUT_MS

  while (Date.now() - startedAt < timeoutMs) {
    await sleep(pollIntervalMs)
    const queryResponse = await fetchWithTimeout(pollUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    }, REQUEST_TIMEOUT_MS)

    const queryText = await queryResponse.text()
    let queryData: SeedancePollResponse = {}
    try {
      queryData = JSON.parse(queryText) as SeedancePollResponse
    } catch {
      queryData = { message: queryText }
    }

    if (!queryResponse.ok) {
      throw new Error(`Seedance task query failed (${queryResponse.status}): ${queryData.message || queryText || queryResponse.statusText}`)
    }

    const status = extractStatus(queryData)
    const videoUrl = extractVideoUrl(queryData)
    if (videoUrl && (!status || ['success', 'succeeded', 'completed', 'complete'].includes(status))) {
      return { videoUrl, taskId, durationSeconds: queryData.data?.data?.duration || duration }
    }
    if (['failed', 'failure', 'canceled', 'cancelled'].includes(status)) {
      throw new Error(`Seedance task ${status}: ${queryData.data?.message || queryData.message || 'no detail returned'}`)
    }
  }

  throw new Error(`Seedance task timed out after ${Math.round(timeoutMs / 1000)}s: ${taskId}`)
}
