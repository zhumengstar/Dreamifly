import { getDefaultTextModelConfigs, getEnabledTextModelConfigs, getPreferredTextModelConfig, isModelConfigReady, type ModelConfigRow } from '@/utils/modelConfigStore'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string | Array<
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
    | { type: 'video_url'; video_url: { url: string } }
  >
}

export interface ChatCompletionRequest {
  model: string
  messages: ChatMessage[]
  temperature?: number
  max_tokens?: number
  stream?: boolean
  chat_template_kwargs?: { enable_thinking?: boolean }
}

export interface ChatCompletionResponse {
  choices: Array<{
    message: {
      content: string
    }
  }>
}

export async function getPromptOptimizationModelConfig(): Promise<ModelConfigRow | null> {
  return getPreferredTextModelConfig()
}

export interface TextModelCandidate {
  id: string
  name: string
  apiUrl: string
  apiKey?: string | null
  model: string
}

function getEnvPromptOptimizationCandidate(): TextModelCandidate | null {
  const apiUrl = process.env.PROMPT_OPTIMIZATION_BASE_URL || process.env.OPEN_AI_API
  if (!apiUrl) return null

  return {
    id: 'env-prompt-optimization',
    name: '环境变量提示词优化模型',
    apiUrl,
    apiKey: process.env.PROMPT_OPTIMIZATION_API_KEY || 'ollama',
    model: process.env.PROMPT_OPTIMIZATION_MODEL || 'Qwen/Qwen3-VL-8B-Instruct-FP8',
  }
}

export async function getPromptOptimizationModelCandidates(): Promise<TextModelCandidate[]> {
  const defaultRows = await getDefaultTextModelConfigs()
  const rows = defaultRows.length > 0 ? defaultRows : await getEnabledTextModelConfigs()
  const candidates: TextModelCandidate[] = rows
    .filter(row => row.protocol === 'openai-chat')
    .map(row => ({
      id: row.id,
      name: row.name,
      apiUrl: row.apiBaseUrl || '',
      apiKey: row.apiKey,
      model: row.modelName || row.id,
    }))
    .filter(candidate => Boolean(candidate.apiUrl.trim() && candidate.model.trim()))

  const envCandidate = getEnvPromptOptimizationCandidate()
  if (envCandidate) {
    const exists = candidates.some(candidate =>
      candidate.apiUrl.replace(/\/+$/, '') === envCandidate.apiUrl.replace(/\/+$/, '') &&
      candidate.model === envCandidate.model
    )
    if (!exists) {
      candidates.push(envCandidate)
    }
  }

  return candidates
}

export function buildChatCompletionsUrl(baseUrl: string) {
  const trimmed = baseUrl.trim().replace(/\/+$/, '')
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`
}

export async function callTextModel(params: {
  apiUrl: string
  apiKey?: string | null
  model: string
  messages: ChatMessage[]
  temperature?: number
  max_tokens?: number
}) {
  const response = await fetch(buildChatCompletionsUrl(params.apiUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(params.apiKey ? { Authorization: `Bearer ${params.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: params.model,
      messages: params.messages,
      temperature: params.temperature ?? 0.7,
      max_tokens: params.max_tokens ?? 1000,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
    } satisfies ChatCompletionRequest),
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`LLM service error: ${response.status} - ${errorText}`)
  }

  const data = await response.json() as ChatCompletionResponse
  const content = data.choices[0]?.message?.content?.trim()
  if (!content) {
    throw new Error('No response content received from LLM service')
  }
  return content
}

export async function callPromptOptimizationModelWithFallback(params: {
  messages: ChatMessage[]
  temperature?: number
  max_tokens?: number
  maxAttempts?: number
}) {
  const candidates = await getPromptOptimizationModelCandidates()
  const attempts = candidates.slice(0, params.maxAttempts ?? 3)

  if (attempts.length === 0) {
    throw new Error('LLM service is not configured')
  }

  const errors: string[] = []
  for (const candidate of attempts) {
    try {
      const content = await callTextModel({
        apiUrl: candidate.apiUrl,
        apiKey: candidate.apiKey,
        model: candidate.model,
        messages: params.messages,
        temperature: params.temperature,
        max_tokens: params.max_tokens,
      })

      if (errors.length > 0) {
        console.warn(`Prompt optimization succeeded after ${errors.length + 1} attempts using ${candidate.name} (${candidate.model})`)
      }

      return content
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      errors.push(`${candidate.name} (${candidate.model}): ${message}`)
      console.warn(`Prompt optimization model failed: ${candidate.name} (${candidate.model}) - ${message}`)
    }
  }

  throw new Error(`All prompt optimization model attempts failed: ${errors.join(' | ')}`)
}

export function resolveTextModelReady(row: Pick<ModelConfigRow, 'enabled' | 'configured' | 'apiBaseUrl' | 'modelName' | 'protocol' | 'apiKey'>) {
  return isModelConfigReady(row)
}
