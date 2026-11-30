import { NextResponse } from 'next/server'
import { getEnabledVideoModelConfigs } from '@/utils/modelConfigStore'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const availableModels = await getEnabledVideoModelConfigs()

    return NextResponse.json({
      models: availableModels,
      total: availableModels.length,
    })
  } catch (error) {
    console.error('Error fetching available video models:', error)
    return NextResponse.json(
      { error: 'Failed to fetch available video models' },
      { status: 500 }
    )
  }
}
