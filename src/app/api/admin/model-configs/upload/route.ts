import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { eq } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/db'
import { user } from '@/db/schema'
import { checkOSSConfig, uploadToOSS } from '@/utils/oss'

export const dynamic = 'force-dynamic'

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

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdmin()
    if ('error' in admin) return admin.error

    if (!checkOSSConfig()) {
      return NextResponse.json({ error: 'OSS配置不完整' }, { status: 500 })
    }

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const folder = typeof formData.get('folder') === 'string' ? String(formData.get('folder')) : 'modelConfigs'

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }
    if (!file.type.startsWith('image/')) {
      return NextResponse.json({ error: 'Invalid file type' }, { status: 400 })
    }
    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: 'File too large' }, { status: 400 })
    }

    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)
    const ext = file.name.split('.').pop() || 'png'
    const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`
    const url = await uploadToOSS(buffer, fileName, folder)

    return NextResponse.json({ url })
  } catch (error) {
    console.error('Error uploading admin model config file:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to upload file' },
      { status: 500 }
    )
  }
}
