import OSS from 'ali-oss'

// Storage provider configuration. Keep the exported function names for existing callers.
type StorageProvider = 'oss' | 'supabase'

function getStorageProvider(): StorageProvider {
  return (process.env.STORAGE_PROVIDER || process.env.MEDIA_STORAGE_PROVIDER || 'oss').toLowerCase() === 'supabase'
    ? 'supabase'
    : 'oss'
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

function getSupabaseUrl(): string {
  return trimTrailingSlash(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '')
}

function getSupabaseKey(): string {
  // Prefer server-side secret/service-role key for upload/delete; fall back to publishable key only if bucket policies allow it.
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  )
}

function getSupabaseBucket(): string {
  return process.env.SUPABASE_STORAGE_BUCKET || process.env.SUPABASE_BUCKET || ''
}

function encodeObjectPath(objectName: string): string {
  return objectName
    .split('/')
    .map(part => encodeURIComponent(part))
    .join('/')
}

function getSupabasePublicUrl(objectName: string): string {
  const baseUrl = getSupabaseUrl()
  const bucket = getSupabaseBucket()
  return `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodeObjectPath(objectName)}`
}

async function uploadToSupabaseStorage(file: Buffer, fileName: string, folder: string = 'avatars'): Promise<string> {
  if (!checkSupabaseConfig()) {
    throw new Error('Supabase Storage配置不完整')
  }

  const objectName = `${folder}/${fileName}`
  const baseUrl = getSupabaseUrl()
  const bucket = getSupabaseBucket()
  const key = getSupabaseKey()
  const uploadUrl = `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeObjectPath(objectName)}`

  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: new Uint8Array(file) as unknown as BodyInit,
  })

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    throw new Error(`Supabase Storage上传失败: ${response.status} ${text}`)
  }

  return getSupabasePublicUrl(objectName)
}

async function deleteFromSupabaseStorage(fileUrl: string): Promise<boolean> {
  try {
    if (!checkSupabaseConfig()) {
      throw new Error('Supabase Storage配置不完整')
    }

    const baseUrl = getSupabaseUrl()
    const bucket = getSupabaseBucket()
    const key = getSupabaseKey()
    const publicPrefix = `${baseUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/`
    const objectPrefix = `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/`
    let objectName = ''

    if (fileUrl.startsWith(publicPrefix)) {
      objectName = decodeURIComponent(fileUrl.substring(publicPrefix.length))
    } else if (fileUrl.startsWith(objectPrefix)) {
      objectName = decodeURIComponent(fileUrl.substring(objectPrefix.length))
    } else {
      const url = new URL(fileUrl)
      const marker = `/storage/v1/object/public/${bucket}/`
      const index = url.pathname.indexOf(marker)
      if (index >= 0) {
        objectName = decodeURIComponent(url.pathname.substring(index + marker.length))
      }
    }

    if (!objectName) {
      return false
    }

    const deleteUrl = `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeObjectPath(objectName)}`
    const response = await fetch(deleteUrl, {
      method: 'DELETE',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    })

    return response.ok || response.status === 404
  } catch (error) {
    console.error('Supabase Storage删除失败:', error)
    return false
  }
}

export function checkSupabaseConfig(): boolean {
  return !!(getSupabaseUrl() && getSupabaseKey() && getSupabaseBucket())
}

// OSS配置
const ossConfig = {
  accessKeyId: process.env.OSS_AK!,
  accessKeySecret: process.env.OSS_SK!,
  bucket: process.env.OSS_BUCKET!,
  endpoint: process.env.OSS_ENDPOINT!,
  secure: true, // 使用HTTPS
}

// 创建OSS客户端实例（仅在配置完整时）
let client: OSS | null = null

function getOSSClient(): OSS {
  if (!client) {
    if (!checkOSSOnlyConfig()) {
      throw new Error('OSS配置不完整')
    }
    client = new OSS(ossConfig)
  }
  return client
}

/**
 * 上传文件到当前配置的对象存储
 * STORAGE_PROVIDER=supabase 时上传到 Supabase Storage；否则上传到阿里云 OSS。
 * @param file 文件对象
 * @param fileName 文件名
 * @param folder 文件夹路径，默认为 'avatars'
 * @returns 返回文件的完整URL
 */
export async function uploadToOSS(
  file: Buffer,
  fileName: string,
  folder: string = 'avatars'
): Promise<string> {
  if (getStorageProvider() === 'supabase') {
    try {
      return await uploadToSupabaseStorage(file, fileName, folder)
    } catch (error) {
      console.error('Supabase Storage上传失败:', error)
      throw new Error('文件上传失败')
    }
  }

  try {
    const ossClient = getOSSClient()
    const objectName = `${folder}/${fileName}`
    
    const result = await ossClient.put(objectName, file)
    
    // 返回文件的完整URL
    return result.url
  } catch (error) {
    console.error('OSS上传失败:', error)
    throw new Error('文件上传失败')
  }
}

/**
 * 删除当前配置的对象存储中的文件
 * @param fileUrl 文件的完整URL
 * @returns 是否删除成功
 */
export async function deleteFromOSS(fileUrl: string): Promise<boolean> {
  if (getStorageProvider() === 'supabase') {
    return deleteFromSupabaseStorage(fileUrl)
  }

  try {
    const ossClient = getOSSClient()
    // 从URL中提取object name
    const url = new URL(fileUrl)
    const objectName = url.pathname.substring(1) // 移除开头的 '/'
    
    await ossClient.delete(objectName)
    return true
  } catch (error) {
    console.error('OSS删除失败:', error)
    return false
  }
}

/**
 * 检查当前存储配置是否完整
 * @returns 配置是否完整
 */
export function checkOSSConfig(): boolean {
  return getStorageProvider() === 'supabase' ? checkSupabaseConfig() : checkOSSOnlyConfig()
}

function checkOSSOnlyConfig(): boolean {
  return !!(
    process.env.OSS_AK &&
    process.env.OSS_SK &&
    process.env.OSS_BUCKET &&
    process.env.OSS_ENDPOINT
  )
}

/**
 * 生成图片缩略图URL
 * OSS 使用阿里云图片处理；Supabase/其他URL直接返回原URL。
 * @param originalUrl 原始图片URL
 * @param width 缩略图宽度（默认300）
 * @param height 缩略图高度（默认300，如果为0则按比例缩放）
 * @param quality 图片质量（1-100，默认80）
 * @returns 缩略图URL
 */
export function getThumbnailUrl(
  originalUrl: string,
  width: number = 300,
  height: number = 300,
  quality: number = 80
): string {
  // 如果不是OSS URL，直接返回原URL
  if (!originalUrl || (!originalUrl.includes('oss') && !originalUrl.includes('aliyuncs'))) {
    return originalUrl
  }

  try {
    const url = new URL(originalUrl)
    
    // 构建图片处理参数
    // m_fill: 等比缩放，短边优先
    // m_lfit: 等比缩放，长边优先
    // m_fixed: 固定宽高，可能会裁剪
    let processParams = `image/resize,m_lfit`
    
    if (width > 0) {
      processParams += `,w_${width}`
    }
    
    if (height > 0) {
      processParams += `,h_${height}`
    }
    
    // 添加质量参数
    if (quality > 0 && quality <= 100) {
      processParams += `/quality,q_${quality}`
    }
    
    // 添加处理参数到URL
    url.searchParams.set('x-oss-process', processParams)
    
    return url.toString()
  } catch (error) {
    console.error('生成缩略图URL失败:', error)
    // 如果URL解析失败，返回原URL
    return originalUrl
  }
}
