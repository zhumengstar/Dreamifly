'use client'


import { createScopedT } from '@/lib/strings'
import Image from 'next/image'
import { useMemo, useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import GenerateSection from '@/components/GenerateSection'
import CommunityMasonry, { type CommunityWork } from '@/components/CommunityMasonry'
import { transferUrl } from '@/utils/locale'
import community from '../communityWorks'
import videoCommunityWorks from '../videoCommunityWorks'

export default function CreateClient() {
  const COMMUNITY_SHOWCASE_LIMIT = 6
  const t = createScopedT('home')
  const router = useRouter()
  const searchParams = useSearchParams()
  const [zoomedImage, setZoomedImage] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'generate' | 'video-generation'>('generate')

  // 当URL参数改变时，更新activeTab状态
  useEffect(() => {
    const tabParam = searchParams.get('tab')
    const newTab = tabParam === 'video' ? 'video-generation' : 'generate'
    setActiveTab(newTab)
  }, [searchParams])

  const initialPrompt = useMemo(() => {
    return searchParams.get('prompt') || ''
  }, [searchParams])

  const initialModel = useMemo(() => {
    return searchParams.get('model') || ''
  }, [searchParams])
  
  // 社区作品数据状态
  const [communityWorks] = useState<CommunityWork[]>(
    (community.slice(0, COMMUNITY_SHOWCASE_LIMIT) as unknown as CommunityWork[])
  )
  
  // 视频社区作品数据状态
  const [videoWorks] = useState<CommunityWork[]>(
    videoCommunityWorks.map(work => ({
      id: work.id,
      image: work.image,
      video: work.video, // 添加视频字段
      prompt: work.prompt,
      model: '视频生成',
      userAvatar: '/images/default-avatar.svg',
      userNickname: '默认',
      avatarFrameId: null,
    })) as CommunityWork[]
  )

  // 图片生成页首屏直接使用本地默认社区作品；视频页继续使用本地视频作品。

  // 将图片URL转换为base64
  const imageUrlToBase64 = async (imageUrl: string): Promise<string | null> => {
    try {
      const response = await fetch(imageUrl)
      const blob = await response.blob()
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onloadend = () => {
          const base64String = reader.result?.toString()
          if (base64String) {
            // 移除 base64 前缀，只返回纯base64字符串
            const base64 = base64String.split(',')[1] || base64String
            resolve(base64)
          } else {
            reject(new Error('Failed to convert image to base64'))
          }
        }
        reader.onerror = reject
        reader.readAsDataURL(blob)
      })
    } catch (error) {
      console.error('Error converting image URL to base64:', error)
      return null
    }
  }

  const navigateToCreate = async (promptText?: string, modelId?: string, imageUrl?: string) => {
    const params = new URLSearchParams()
    if (promptText) params.set('prompt', promptText)
    // 只有当模型ID存在且不是"默认"时才传递模型参数
    if (modelId && modelId.trim() !== '' && modelId !== '默认') {
      params.set('model', modelId)
    }
    // 如果当前是视频生成模式，保持tab参数
    if (activeTab === 'video-generation') {
      params.set('tab', 'video')
    }
    const query = params.toString()
    router.push(transferUrl(`/create${query ? `?${query}` : ''}`))

    // 如果有图片URL，转换为base64并存储到sessionStorage，供GenerateSection使用
    if (imageUrl && activeTab === 'video-generation') {
      const base64 = await imageUrlToBase64(imageUrl)
      if (base64) {
        sessionStorage.setItem('videoReferenceImage', base64)
        // 触发自定义事件，通知GenerateSection
        window.dispatchEvent(new CustomEvent('videoReferenceImageReady', { detail: { base64, prompt: promptText } }))
      }
    }

    // 同页跳转时手动滚回顶部，确保用户立即看到生成表单
    window.setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }, 50)
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-gray-100 to-gray-50 overflow-x-hidden">
      {/* 图片放大模态框 */}
      {zoomedImage && (
        <div
          className="fixed inset-0 bg-gray-200/95 backdrop-blur-md z-50 flex flex-col items-center justify-center p-4 animate-fadeInUp"
          onClick={() => setZoomedImage(null)}
        >
          {/* 顶部控制栏 */}
          <div className="w-full max-w-[1400px] flex justify-end mb-4">
            <button
              className="p-2 text-gray-700 hover:text-gray-900 transition-colors hover:scale-110 transform duration-300 bg-gray-100/50 rounded-full hover:bg-gray-200/50"
              onClick={(e) => {
                e.stopPropagation()
                setZoomedImage(null)
              }}
              aria-label={t('banner.closeButton')}
            >
              <svg className="w-6 h-6 sm:w-8 sm:h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* 图片容器 */}
          <div className="relative w-full h-full flex items-center justify-center">
            <div className="relative w-full max-w-[1400px] max-h-[calc(100vh-8rem)] flex items-center justify-center">
              <Image
                src={zoomedImage}
                alt="Zoomed preview"
                width={1400}
                height={800}
                className="max-w-full max-h-[calc(100vh-8rem)] w-auto h-auto object-contain rounded-lg shadow-2xl border border-orange-400/30 animate-scaleIn"
                onClick={(e) => e.stopPropagation()}
                priority={false}
              />
            </div>
          </div>

          {/* 底部提示 */}
          <div className="w-full max-w-[1400px] mt-4 text-center text-sm text-gray-600">
            <p>{t('preview.closeHint')}</p>
          </div>
        </div>
      )}

      <main className="transition-all duration-300 mx-auto lg:pl-40 pt-10 sm:pt-8 lg:pt-2 lg:mt-0">
        <GenerateSection
          communityWorks={activeTab === 'video-generation' ? videoWorks : communityWorks}
          initialPrompt={initialPrompt}
          initialModel={initialModel}
          activeTab={activeTab}
          onTabChange={setActiveTab}
        />

        {/* Community Showcase Section - 同步首页优化方案 */}
        <section
          id="community-showcase"
          className="py-14 sm:py-20 px-5 sm:px-8 lg:px-12 xl:px-16 2xl:px-20 bg-gray-50/90 backdrop-blur-md relative"
        >
          <div className="w-full max-w-[1260px] mx-auto relative px-4 sm:px-6">
            {/* 头部区域：与首页保持一致的优化结构 */}
            <div className="text-center mb-10 sm:mb-14">
              {/* 主标题 + 社区图标 */}
              <div className="flex items-center justify-center gap-3 sm:gap-4 mb-6">
                <div className="p-2.5 sm:p-3 rounded-2xl bg-gradient-to-br from-orange-100 to-amber-50 border border-orange-200 shadow-sm">
                  <Image
                    src="/common/comunity.svg"
                    alt="Community"
                    width={32}
                    height={32}
                    className="w-7 h-7 sm:w-8 sm:h-8"
                    priority={false}
                  />
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 animate-fadeInUp">
                  {t('community.title')}
                </h2>
              </div>

              {/* 副标题 + 立即进入按钮 */}
              <div className="animate-fadeInUp animation-delay-200">
                <p className="text-base sm:text-lg text-gray-600 mb-5 max-w-2xl mx-auto">
                  {t('community.subtitle')}
                </p>

                {/* 核心优化：显眼的完整社区入口 */}
                <button
                  type="button"
                  onClick={() => router.push(transferUrl('/community'))}
                  className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 px-6 sm:px-8 py-3 sm:py-3.5 text-sm sm:text-base font-semibold text-white shadow-lg shadow-orange-500/25 transition-all duration-300 hover:shadow-orange-500/40 hover:scale-105 hover:from-orange-400 hover:to-amber-400 active:scale-95"
                >
                  <span>进入社区</span>
                  <svg className="w-4 h-4 sm:w-5 sm:h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                  </svg>
                </button>
              </div>
            </div>

            {/* 微型社区展示 */}
            <div className="animate-fadeInUp animation-delay-300">
              <CommunityMasonry
                works={activeTab === 'video-generation' ? videoWorks : communityWorks}
                onGenerateSame={(prompt, model, imageUrl) => navigateToCreate(prompt, model, imageUrl)}
                onPreview={(img) => setZoomedImage(img)}
                generateSameText={t('community.generateSame')}
              />
            </div>

          </div>
        </section>
      </main>
    </div>
  )
}

