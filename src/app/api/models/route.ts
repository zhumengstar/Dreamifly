import { NextResponse } from 'next/server'
import { getEnabledImageModelConfigs } from '@/utils/modelConfigStore'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const availableModels = await getEnabledImageModelConfigs()

    return NextResponse.json({
      models: availableModels,
      total: availableModels.length,
    })
  } catch (error) {
    console.error('Error fetching available models:', error)
    return NextResponse.json(
      { error: 'Failed to fetch available models' },
      { status: 500 }
    )
  }
}
