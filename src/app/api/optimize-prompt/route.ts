import { NextRequest, NextResponse } from 'next/server'
import { ALL_MODELS } from '@/utils/modelConfig'
import { callPromptOptimizationModelWithFallback } from '@/utils/textModelApi'

function detectLanguage(text: string): 'chinese' | 'english' {
  const chineseChars = (text.match(/[\u4e00-\u9fa5]/g) || []).length
  const englishChars = (text.match(/[a-zA-Z]/g) || []).length
  return chineseChars > 0 && chineseChars >= englishChars ? 'chinese' : 'english'
}

function modelSupportsChinese(modelId: string | undefined): boolean {
  if (!modelId) return false
  const model = ALL_MODELS.find(m => m.id === modelId)
  return model?.tags?.includes('chineseSupport') || false
}

export async function POST(request: NextRequest) {
  try {
    const { prompt, modelId } = await request.json()

    if (!prompt || typeof prompt !== 'string') {
      return NextResponse.json({ error: 'Prompt is required and must be a string' }, { status: 400 })
    }

    const inputLanguage = detectLanguage(prompt)
    const isChineseInput = inputLanguage === 'chinese'
    const supportsChinese = modelSupportsChinese(modelId)

    let systemPrompt = ''
    if (supportsChinese) {
      systemPrompt = isChineseInput
        ? `你是一位专业的AI提示词优化工程师，专注于文本到图像（T2I）生成。你的任务是优化和完善用户提供的提示词，使其在图像合成模型中达到最佳效果。请严格遵循以下规则：

语言保持：保持提示词为中文，不要翻译成英文。在中文的基础上进行优化和增强。
细节增强：如果提示词模糊或缺乏视觉细节，请添加适当的细节，包括主体、风格、构图、细节、质量标签。
模型意识：使用与主要T2I模型兼容的术语和结构优化提示词。
语法和清晰度修正：纠正所有语法错误和不当措辞。确保提示词简洁、逻辑清晰。
保持核心意图：永远不要改变基本主题或概念。
输出格式：只返回优化后的中文提示词。`
        : `You are an expert AI Prompt Optimization Engineer specializing in text-to-image (T2I) generation. Keep the prompt in English and optimize it without translating to Chinese. Return only the optimized English prompt.`
    } else {
      systemPrompt = `You are an expert AI Prompt Optimization Engineer specializing in text-to-image (T2I) generation. Translate Chinese input into fluent English if needed and return only the optimized English prompt.`
    }

    const optimizedPrompt = await callPromptOptimizationModelWithFallback({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt },
      ],
      temperature: 0.7,
      max_tokens: process.env.PROMPT_OPTIMIZATION_MAX_TOKENS
        ? parseInt(process.env.PROMPT_OPTIMIZATION_MAX_TOKENS, 10)
        : (process.env.MAX_TOKENS ? parseInt(process.env.MAX_TOKENS, 10) : 1000),
      maxAttempts: 3,
    })

    return NextResponse.json({
      success: true,
      originalPrompt: prompt,
      optimizedPrompt,
    })
  } catch (error) {
    console.error('Error in optimize-prompt API:', error)
    return NextResponse.json(
      {
        error: 'Failed to optimize prompt',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    )
  }
}
