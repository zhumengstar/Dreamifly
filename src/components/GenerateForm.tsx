import { createScopedT } from '@/lib/strings'
import { useState, useEffect, useRef } from 'react'
import Image from 'next/image'
import { getAvailableModels, filterModelsByImageCount, type ModelConfig, getModelThresholds, supportsStepsModification, supportsResolutionModification, GPT_IMAGE_2_RATIO_SIZES, isGptImage2Model } from '@/utils/modelConfig'
import Toast from './Toast'
import ModelDropdown from './ModelDropdown'

type ModelWithAvailability = ModelConfig & { isAvailable: boolean };
const DEFAULT_IMAGE_ASPECT_RATIO = '9:16';

interface GenerateFormProps {
  width: number;
  setWidth: (value: number) => void;
  height: number;
  setHeight: (value: number) => void;
  steps: number;
  setSteps: (value: number) => void;
  batch_size: number;
  setBatchSize: (value: number) => void;
  model: string;
  setModel: (value: string) => void;
  status: 'loading' | 'authenticated' | 'unauthenticated';
  promptRef: React.RefObject<HTMLTextAreaElement | null>;
  communityWorks: { prompt: string }[];
  isGenerating: boolean;
  uploadedImages: string[];
  setUploadedImages: (value: string[] | ((prev: string[]) => string[])) => void;
  stepsError?: string | null;
  batchSizeError?: string | null;
  imageCountError?: string | null;
  batchSizeRef?: React.RefObject<HTMLInputElement | null>;
  generatedImageToSetAsReference?: string | null;
  setIsQueuing?: (value: boolean) => void;
  isHighResolution: boolean;
  setIsHighResolution: (value: boolean) => void;
  aspectRatio: string;
  setAspectRatio: (value: string) => void;
  embedded?: boolean;
}

export default function GenerateForm({
  width,
  setWidth,
  height,
  setHeight,
  steps,
  setSteps,
  batch_size,
  setBatchSize,
  model,
  setModel,
  status,
  isGenerating,
  uploadedImages,
  setUploadedImages,
  stepsError,
  batchSizeError,
  imageCountError,
  batchSizeRef,
  generatedImageToSetAsReference,
  setIsQueuing: setIsQueuingProp,
  isHighResolution,
  setIsHighResolution,
  aspectRatio,
  setAspectRatio,
  embedded = false
}: GenerateFormProps) {
  const t = createScopedT('home.generate')
  const [progress, setProgress] = useState(0)
  const [estimatedTime, setEstimatedTime] = useState(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const dragTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const [availableModels, setAvailableModels] = useState<ModelConfig[]>([])
  const [modelsLoading, setModelsLoading] = useState(true)
  const [isQueuing, setIsQueuing] = useState(false)
  const previousModelRef = useRef<string>(model)
  const [toast, setToast] = useState<{ message: string; type: 'error' | 'warning' | 'success' | 'info' } | null>(null)
  const DEFAULT_PIXELS = 1024 * 1024
  const MIN_DIMENSION = 64
  const getTargetPixels = (useHigh: boolean) => {
    const thresholds = getModelThresholds(model)
    const normalPixels = thresholds.normalResolutionPixels || DEFAULT_PIXELS
    const highPixels = thresholds.highResolutionPixels || 1416 * 1416
    return useHigh ? highPixels : normalPixels
  }

  const normalizeAspectRatio = (w: number, h: number) => {
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
    if (w <= 0 || h <= 0) return '1:1'
    const divisor = gcd(Math.round(w), Math.round(h))
    const ratioW = Math.max(1, Math.round(w / divisor))
    const ratioH = Math.max(1, Math.round(h / divisor))
    return `${ratioW}:${ratioH}`
  }

  const getDimensionsByPixels = (targetPixels: number, ratio: string) => {
    const [wStr, hStr] = ratio.split(':')
    const w = parseInt(wStr) || 1
    const h = parseInt(hStr) || 1
    const ratioNum = w / h || 1

    let newWidth = Math.round(Math.sqrt(targetPixels * ratioNum) / 8) * 8
    let newHeight = Math.round(newWidth / ratioNum / 8) * 8

    // 如果像素误差较大，使用另一套计算方案
    if (newWidth * newHeight < targetPixels * 0.9 || newWidth * newHeight > targetPixels * 1.1) {
      newHeight = Math.round(Math.sqrt(targetPixels / ratioNum) / 8) * 8
      newWidth = Math.round(newHeight * ratioNum / 8) * 8
    }

    // 保证最小边界同时保持比例
    if (newWidth < MIN_DIMENSION || newHeight < MIN_DIMENSION) {
      if (ratioNum >= 1) {
        newWidth = Math.max(newWidth, Math.round(MIN_DIMENSION / 8) * 8)
        newHeight = Math.round(newWidth / ratioNum / 8) * 8
        if (newHeight < MIN_DIMENSION) {
          newHeight = Math.round(MIN_DIMENSION / 8) * 8
          newWidth = Math.round(newHeight * ratioNum / 8) * 8
        }
      } else {
        newHeight = Math.max(newHeight, Math.round(MIN_DIMENSION / 8) * 8)
        newWidth = Math.round(newHeight * ratioNum / 8) * 8
        if (newWidth < MIN_DIMENSION) {
          newWidth = Math.round(MIN_DIMENSION / 8) * 8
          newHeight = Math.round(newWidth / ratioNum / 8) * 8
        }
      }
    }

    return { width: newWidth, height: newHeight }
  }
  
  // 获取未登录用户延迟时间（秒）
  const unauthDelay = parseInt(process.env.NEXT_PUBLIC_UNAUTHENTICATED_USER_DELAY || '20', 10)

  const getTagStyle = (tag: string) => {
    switch (tag) {
      case 'chineseSupport':
        return 'bg-gradient-to-r from-orange-600/30 to-amber-600/30 text-amber-900 border-amber-500/40';
      case 'fastGeneration':
        return 'bg-gradient-to-r from-green-600/30 to-emerald-600/30 text-emerald-900 border-emerald-500/40';
      case 'realisticStyle':
        return 'bg-gradient-to-r from-purple-600/30 to-violet-600/30 text-violet-900 border-violet-500/40';
      default:
        return 'bg-gradient-to-r from-gray-600/30 to-slate-600/30 text-slate-900 border-slate-500/40';
    }
  };

  const getModelDescription = (modelOption: ModelConfig) => {
    if (modelOption.description?.trim()) {
      return modelOption.description.trim()
    }

    const key = `form.model.descriptions.${modelOption.id.replace(/\./g, '')}`
    const translated = t(key)
    return translated === `home.generate.${key}` ? '' : translated
  }

  const getTagLabel = (tag: string) => {
    const tagLabels: Record<string, string> = {
      chineseSupport: t('form.model.tags.chineseSupport'),
      fastGeneration: t('form.model.tags.fastGeneration'),
      realisticStyle: t('form.model.tags.realisticStyle'),
      animeSpecialty: t('form.model.tags.animeSpecialty'),
      asianPortrait: t('form.model.tags.asianPortrait'),
      aiMuling: 'AI Muling',
      'ai-muling': 'AI Muling',
      official: '官方',
      custom: '自定义'
    }

    if (tagLabels[tag]) {
      return tagLabels[tag]
    }

    if (/^[a-z0-9_-]{2,24}$/i.test(tag)) {
      return tag
        .replace(/^ai[-_]?/i, 'AI ')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, char => char.toUpperCase())
    }

    return ''
  }

  // 防抖的拖拽状态更新
  const setDraggingWithDebounce = (value: boolean) => {
    if (dragTimeoutRef.current) {
      clearTimeout(dragTimeoutRef.current)
    }
    
    if (value) {
      setIsDragging(true)
    } else {
      dragTimeoutRef.current = setTimeout(() => {
        setIsDragging(false)
      }, 100) // 100ms 防抖延迟
    }
  }

  // 加载可用模型
  useEffect(() => {
    let isCancelled = false;

    const loadModels = async () => {
      try {
        setModelsLoading(true);
        const models = await getAvailableModels();
        if (isCancelled) return;
        setAvailableModels(models);
        if (models.length === 0 && model) {
          setModel('');
        } else if (models.length > 0 && (!model || !models.some(modelOption => modelOption.id === model))) {
          const defaultModel = models.find(modelOption => modelOption.isRecommended) || models[0];
          setModel(defaultModel.id);
        }
      } catch (error) {
        if (isCancelled) return;
        console.error('Failed to load models:', error);
        // 如果加载失败，使用空数组
        setAvailableModels([]);
        if (model) {
          setModel('');
        }
      } finally {
        if (isCancelled) return;
        setModelsLoading(false);
      }
    };

    loadModels();

    return () => {
      isCancelled = true;
    };
  }, []);

  // 获取模型基础积分消耗
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (isGenerating) {
      let generationTime: number;

      if (model === 'nano-banana-2') {
        generationTime = isHighResolution ? 50 : 25;
      } else if (isGptImage2Model(model)) {
        generationTime = isHighResolution ? 60 : 45;
      } else {
        // 计算预期时间：基于像素数、步数和模型
        // 基准：1024*1024像素，30步 = 60秒 (HiDream-full-fp8)
        const basePixels = 1024 * 1024;
        const baseSteps = 30;
        const baseTime = 60;

        // 模型时间系数
        const modelTimeFactors = {
          'HiDream-full-fp16': 2.0,    // 两倍于 fp8
          'HiDream-full-fp8': 1.0,     // 基准
          'Flux-Dev': 0.67,            // 40s/60s
          'Flux-Kontext': 1.0,         // 40s/60s
          'Flux-Krea': 0.67,           // 40s/60s (与Flux-Dev类似)
          'Stable-Diffusion-3.5': 0.67,  // 40s/60s
          'Qwen-Image': 1.5,             // 48s/60s
          'Qwen-Image-Edit': 1.2,
          'Wai-SDXL-V150': 0.1,
          'Wai-SDXL-V170': 0.1,
          'Z-Image': 0.325,
          'Z-Image-Turbo': 0.325,      // 20步1024*1024=13秒，换算到30步基准：13*(30/20)/60 = 0.325
        };

        const currentPixels = width * height;
        const pixelFactor = currentPixels / basePixels;
        const stepsFactor = steps / baseSteps;
        const modelFactor = modelTimeFactors[model as keyof typeof modelTimeFactors] || 1.0;

        generationTime = baseTime * pixelFactor * stepsFactor * modelFactor;
      }

      // 预期时间只显示生图时间，不包含排队时间
      setEstimatedTime(generationTime);
      
      // 如果用户未登录，先设置排队状态
      if (status === 'unauthenticated') {
        setIsQueuing(true);
        setIsQueuingProp?.(true);
      }
      
      // 进度条动画
      let currentProgress = 0;
      const startTime = Date.now();
      let queuingEnded = false; // 使用局部变量而不是state来避免重新渲染导致timer重置
      
      timer = setInterval(() => {
        const currentTime = Date.now();
        const elapsedTime = (currentTime - startTime) / 1000; // 转换为秒
        
        // 如果用户未登录且在排队期间
        if (status === 'unauthenticated' && elapsedTime < unauthDelay) {
          // 排队期间进度保持为0
          setProgress(0);
          return;
        }
        
        // 排队结束，开始生成（只执行一次）
        if (status === 'unauthenticated' && !queuingEnded) {
          queuingEnded = true;
          setIsQueuing(false);
          setIsQueuingProp?.(false);
        }
        
        // 计算实际生成的时间比例（排除排队时间）
        const generationElapsedTime = status === 'unauthenticated' 
          ? elapsedTime - unauthDelay 
          : elapsedTime;
        const timeRatio = generationElapsedTime / generationTime;
        
        // 计算目标进度
        let targetProgress;
        if (timeRatio < 0.2) {
          // 前20%时间快速进展到30%
          targetProgress = timeRatio * 2 * 30;
        } else if (timeRatio < 0.8) {
          // 20%-80%时间进展到80%
          targetProgress = 40 + (timeRatio - 0.2) * (40 / 0.6);
        } else {
          // 最后20%时间进展到95%
          targetProgress = 80 + (timeRatio - 0.8) * (15 / 0.2);
        }
        
        // 平滑过渡到目标进度
        const maxStep = 0.5; // 每帧最大进度变化
        const step = Math.min(maxStep, Math.abs(targetProgress - currentProgress));
        
        if (targetProgress > currentProgress) {
          currentProgress = Math.min(95, currentProgress + step);
        } else {
          currentProgress = Math.max(currentProgress - step, currentProgress);
        }
        
        setProgress(currentProgress);
      }, 50); // 更频繁的更新以获得更平滑的动画
    } else {
      setProgress(0);
      setEstimatedTime(0);
      setIsQueuing(false);
      setIsQueuingProp?.(false);
    }

    return () => {
      if (timer) {
        clearInterval(timer);
      }
    };
  }, [isGenerating, steps, width, height, model, isHighResolution, status, unauthDelay, setIsQueuingProp]);

  // 当模型切换时，自动调整步数和分辨率到新模型的默认值
  useEffect(() => {
    // 只在模型真正改变时执行调整逻辑
    const currentModel = model;
    if (previousModelRef.current === currentModel) {
      return;
    }
    
    const thresholds = getModelThresholds(currentModel);
    
    // 如果模型支持步数修改，切换到新模型时总是设置为普通步数
    // 这样可以避免切换到新模型时自动选择高步数
    if (thresholds.normalSteps !== null && thresholds.highSteps !== null) {
      // 无论当前步数是什么，切换到新模型时都设置为普通步数
      setSteps(thresholds.normalSteps);
    }
    
    // 如果模型支持分辨率修改，重置为普通分辨率状态
    if (thresholds.normalResolutionPixels !== null && thresholds.highResolutionPixels !== null) {
      // 重置高分辨率开关为关闭状态
      setIsHighResolution(false);

      const currentAspectRatio = aspectRatio;
      const normalPixels = thresholds.normalResolutionPixels || DEFAULT_PIXELS;
      const { width: newWidth, height: newHeight } = getDimensionsByPixels(normalPixels, currentAspectRatio);

      setWidth(newWidth);
      setHeight(newHeight);
    } else {
      // 如果模型不支持分辨率修改，保持当前宽高不变
    }
    
    // 更新上一次的模型
    previousModelRef.current = currentModel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]); // 只依赖 model，确保只在模型改变时执行，aspectRatio 在函数内部使用当前值

  // 清理防抖定时器
  useEffect(() => {
    return () => {
      if (dragTimeoutRef.current) {
        clearTimeout(dragTimeoutRef.current)
      }
    }
  }, [])

  // 获取当前模型信息
  const currentModel = availableModels.find(m => m.id === model);
  const maxImages = currentModel?.maxImages || 1;
  const canUploadMore = uploadedImages.length < maxImages;

  useEffect(() => {
    if (uploadedImages.length > maxImages) {
      setUploadedImages((prev: string[]) => prev.slice(0, maxImages))
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }, [maxImages, uploadedImages.length, setUploadedImages])

  // 上传图片区域，始终显示
  const renderImageUploadSection = () => {
    return (
      <div data-image-upload-section>
        <label className="flex items-center text-sm font-medium text-gray-900 mb-4">
          <img src="/form/upload.svg" alt="Upload" className="w-5 h-5 mr-2 text-gray-800 [&>path]:fill-current" />
          {t('form.upload.label')}
        </label>
        <div className="relative">
          <div className="flex flex-wrap gap-3 sm:gap-4">
            {uploadedImages.map((image, index) => (
              <div key={index} className="group relative w-28 sm:w-32 md:w-36 aspect-[4/3] rounded-2xl overflow-hidden border border-orange-400/40 bg-white/50 shadow-lg hover:shadow-xl transition-all duration-300 hover:border-orange-400/50">
                <Image
                  src={`data:image/jpeg;base64,${image}`}
                  alt={`Uploaded reference ${index + 1}`}
                  fill
                  className="object-contain"
                />
                {/* 图片标记 */}
                <div className="absolute bottom-3 left-3 px-3 py-1.5 bg-white/90 backdrop-blur-sm rounded-full text-xs font-semibold text-gray-900 border border-orange-400/40 shadow-lg">
                  Image{index + 1}
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveImage(index)}
                  className="absolute top-3 right-3 p-2 bg-white/90 backdrop-blur-sm rounded-full text-gray-900 hover:text-red-500 hover:bg-red-100/20 transition-all duration-300 shadow-lg border border-orange-200/50 hover:border-red-500/50 opacity-0 group-hover:opacity-100"
                  aria-label="Remove image"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
            {/* 添加图片卡片 - 根据模型限制控制可用性 */}
            <div
              onClick={canUploadMore ? () => fileInputRef.current?.click() : undefined}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`${!canUploadMore ? 'hidden' : ''} group relative w-28 sm:w-32 md:w-36 aspect-[4/3] rounded-2xl border-2 border-dashed flex flex-col items-center justify-center transition-all duration-300 p-3 ${
                canUploadMore 
                  ? (isDragging 
                      ? 'border-orange-500 bg-gradient-to-br from-orange-100/20 to-amber-100/20 shadow-lg shadow-orange-400/20' 
                      : 'border-orange-400/40 bg-gradient-to-br from-white/50 to-white/50 hover:border-orange-400/60 hover:bg-gradient-to-br hover:from-white/60 hover:to-white/60 cursor-pointer hover:shadow-lg hover:shadow-orange-400/10')
                  : 'border-orange-200/30 bg-gradient-to-br from-white/30 to-white/30 cursor-not-allowed opacity-60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
                disabled={!canUploadMore}
              />
              <div className={`flex flex-col items-center justify-center h-full space-y-2 ${canUploadMore ? 'group-hover:scale-105 transition-transform duration-300' : ''}`}>
                <div className={`relative ${canUploadMore ? 'group-hover:animate-pulse' : ''}`}>
                  <svg className={`w-5 h-5 ${canUploadMore ? 'text-orange-500/70 group-hover:text-orange-400' : 'text-orange-300/50'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                  </svg>
                  {canUploadMore && (
                    <div className="absolute inset-0 bg-gradient-to-r from-orange-100/20 to-amber-100/20 rounded-full blur-xl opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
                  )}
                </div>
                <div className="text-center">
                  {canUploadMore ? (
                    <div className="space-y-1">
                      <p className="text-gray-900/90 font-medium text-xs sm:text-sm group-hover:text-gray-900 transition-colors leading-tight">
                        {t('form.upload.clickOrDrag')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-orange-400/80 font-medium text-xs sm:text-sm leading-tight">
                        {t('form.upload.limitReached')}
                      </p>
                      <p className="text-orange-500/60 text-[11px] sm:text-xs leading-tight">
                        {t('form.upload.maxImages', { maxImages })}
                      </p>
                    </div>
                  )}
                </div>
              </div>
              {/* 拖拽时的视觉反馈 */}
              {isDragging && canUploadMore && (
                <div className="absolute inset-0 bg-gradient-to-br from-orange-100/30 to-amber-100/30 rounded-2xl flex items-center justify-center">
                  <div className="px-2 text-center text-gray-900 font-semibold text-xs sm:text-sm">{t('form.upload.dropToUpload')}</div>
                </div>
              )}
            </div>
          </div>
        </div>
        {imageCountError && (
          <div className="mt-3 p-3 bg-red-50 border border-red-300 rounded-lg animate-fadeInUp">
            <p className="text-sm font-medium text-red-600 flex items-center">
              <svg className="w-4 h-4 mr-2 flex-shrink-0" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z" clipRule="evenodd" />
              </svg>
              {imageCountError}
            </p>
          </div>
        )}
      </div>
    );
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (uploadedImages.length >= maxImages) {
      setToast({ message: t('error.validation.imageCountLimit', { model: currentModel?.name || model, maxImages }), type: 'error' })
      return
    }

    // 验证文件类型
    if (!file.type.startsWith('image/')) {
      setToast({ message: t('error.validation.fileType'), type: 'error' })
      return
    }

    // 验证文件大小（最大 10MB）
    if (file.size > 10 * 1024 * 1024) {
      setToast({ message: t('error.validation.fileSize'), type: 'error' })
      return
    }

    try {
      // 读取文件为 base64
      const reader = new FileReader()
      reader.onload = (event) => {
        if (event.target?.result) {
          // 移除 base64 前缀（如 "data:image/jpeg;base64,"）
          const base64String = event.target.result.toString().split(',')[1]
          
          // 创建图片对象以获取尺寸
          const img = new window.Image()
          img.onload = () => {
            // 默认以百万像素限制分辨率，并继承原图比例
            const ratio = normalizeAspectRatio(img.width, img.height)
            const targetPixels = getTargetPixels(false)
            const { width: finalWidth, height: finalHeight } = getDimensionsByPixels(targetPixels, ratio)

            setIsHighResolution(false)
            setAspectRatio(ratio)
            setWidth(finalWidth)
            setHeight(finalHeight)

            // 更新父组件中的图片数据（使用无前缀的 base64）
            const nextImageCount = uploadedImages.length + 1
            setUploadedImages((prev: string[]) => [...prev, base64String])
            switchToReferenceImageDefaultModel(nextImageCount)
          }
          img.src = event.target.result as string
        }
      }
      reader.readAsDataURL(file)
    } catch (error) {
      console.error('Error processing image:', error)
      setToast({ message: t('error.validation.imageProcessing'), type: 'error' })
    }
  }

  const handleRemoveImage = (index: number) => {
    setUploadedImages((prev: string[]) => prev.filter((_: string, i: number) => i !== index))
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (canUploadMore) {
      setDraggingWithDebounce(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDraggingWithDebounce(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDraggingWithDebounce(false)
    
    if (!canUploadMore) {
      setToast({ message: t('error.validation.imageCountLimit', { model: currentModel?.name || model, maxImages }), type: 'error' })
      return
    }
    
    const file = e.dataTransfer.files?.[0]
    if (!file) return

    // 验证文件类型
    if (!file.type.startsWith('image/')) {
      setToast({ message: t('error.validation.fileType'), type: 'error' })
      return
    }

    // 验证文件大小（最大 10MB）
    if (file.size > 10 * 1024 * 1024) {
      setToast({ message: t('error.validation.fileSize'), type: 'error' })
      return
    }

    // 使用与 handleImageUpload 相同的处理逻辑
    const reader = new FileReader()
    reader.onload = (event) => {
      if (event.target?.result) {
        const base64String = event.target.result.toString().split(',')[1]
        const img = new window.Image()
        img.onload = () => {
          const ratio = normalizeAspectRatio(img.width, img.height)
          const targetPixels = getTargetPixels(false)
          const { width: finalWidth, height: finalHeight } = getDimensionsByPixels(targetPixels, ratio)

          setIsHighResolution(false)
          setAspectRatio(ratio)
          setWidth(finalWidth)
          setHeight(finalHeight)
          const nextImageCount = uploadedImages.length + 1
          setUploadedImages((prev: string[]) => [...prev, base64String])
          switchToReferenceImageDefaultModel(nextImageCount)
          console.log('GenerateForm: Successfully set uploadedImage to new base64 string')
          console.log('GenerateForm: New image dimensions:', finalWidth, 'x', finalHeight)
        }
        img.src = event.target.result as string
      }
    }
    reader.readAsDataURL(file)
  }

  // 根据上传图片数量过滤可用模型
  const filteredModels: ModelWithAvailability[] = filterModelsByImageCount(uploadedImages.length, availableModels);
  const qualityThresholds = getModelThresholds(model)
  const supportsHighSteps = supportsStepsModification(model)
  const supportsHighResolutionOption = supportsResolutionModification(model)
  const normalSteps = qualityThresholds.normalSteps || 10
  const highSteps = qualityThresholds.highSteps || 20
  const normalPixels = qualityThresholds.normalResolutionPixels || 1024 * 1024
  const highPixels = qualityThresholds.highResolutionPixels || 1416 * 1416
  const isHighStepsEnabled = supportsHighSteps ? steps >= highSteps : false
  const isHighQualityEnabled =
    (supportsHighSteps ? isHighStepsEnabled : true) &&
    (supportsHighResolutionOption ? isHighResolution : true) &&
    (supportsHighSteps || supportsHighResolutionOption)

  const handleHighQualityToggle = () => {
    const enableHighQuality = !isHighQualityEnabled

    if (supportsHighSteps) {
      setSteps(enableHighQuality ? highSteps : normalSteps)
    }

    if (supportsHighResolutionOption) {
      setIsHighResolution(enableHighQuality)

      const gptImage2Size = isGptImage2Model(model) ? GPT_IMAGE_2_RATIO_SIZES[aspectRatio] || GPT_IMAGE_2_RATIO_SIZES[DEFAULT_IMAGE_ASPECT_RATIO] : null
      const { width: newWidth, height: newHeight } = gptImage2Size
        ? (enableHighQuality ? gptImage2Size.high : gptImage2Size.normal)
        : getDimensionsByPixels(enableHighQuality ? highPixels : normalPixels, aspectRatio)
      setWidth(newWidth)
      setHeight(newHeight)
    }
  }

  const switchToReferenceImageDefaultModel = (nextImageCount: number) => {
    const currentModelConfig = availableModels.find(modelOption => modelOption.id === model)
    if (
      currentModelConfig?.use_i2i &&
      nextImageCount <= (currentModelConfig.maxImages || 0)
    ) {
      return
    }

    const fallbackModel = availableModels.find(modelOption =>
      modelOption.use_i2i &&
      nextImageCount <= (modelOption.maxImages || 0)
    )

    if (fallbackModel && fallbackModel.id !== model) {
      setModel(fallbackModel.id)
    }
  }

  // 跟踪初始模型（用于判断是否是从URL传入的）
  const initialModelRef = useRef<string | null>(null)
  const previousModelForTrackingRef = useRef<string>(model)
  const hasRecordedInitialModel = useRef(false)
  
  // 记录初始模型，用于识别从URL传入的模型
  useEffect(() => {
    // 首次渲染时记录初始模型
    if (!hasRecordedInitialModel.current) {
      initialModelRef.current = model
      hasRecordedInitialModel.current = true
      previousModelForTrackingRef.current = model
      return
    }
    
    if (model !== previousModelForTrackingRef.current) {
      if (!previousModelForTrackingRef.current && model) {
        initialModelRef.current = model
      }
      previousModelForTrackingRef.current = model
    }
  }, [model])

  // 如果当前选中的模型不可用，自动切换到第一个可用模型
  // 注意：如果模型是从URL传入的（初始模型），不要自动切换（除非因为图片数量限制导致不兼容）
  useEffect(() => {
    if (modelsLoading) return;
    if (availableModels.length === 0) {
      if (model) setModel('');
      return;
    }
    
    const currentModel = filteredModels.find(m => m.id === model)
    const modelExistsInAll = availableModels.some(m => m.id === model)
    const isInitialModel = initialModelRef.current === model
    const selectedModelConfig = availableModels.find(m => m.id === model)
    
    // 当前模型本身支持图生图且图片数量没有超过上限时，不自动切换模型。
    if (
      uploadedImages.length > 0 &&
      selectedModelConfig?.use_i2i &&
      uploadedImages.length <= selectedModelConfig.maxImages
    ) {
      return
    }
    
    // 如果模型是初始模型（可能是从URL传入的）且存在于所有模型中，即使暂时不可用也保留
    // 只有在因为图片数量限制导致模型不兼容时才切换
    if (isInitialModel && modelExistsInAll) {
      // 检查是否因为图片数量限制导致不兼容
      const modelConfig = availableModels.find(m => m.id === model)
      if (modelConfig) {
        const maxImages = modelConfig.maxImages || 0
        // 如果上传的图片数量超过了模型限制，才需要切换
        if (uploadedImages.length <= maxImages) {
          return // 保留初始模型（可能是从URL传入的）
        }
      }
    }
    
    // 只有当模型不在filteredModels中（因为图片数量限制）或不可用时，才自动切换
    if (!currentModel || (currentModel && !currentModel.isAvailable)) {
      const firstAvailable = filteredModels.find(m => m.isAvailable)
      if (firstAvailable && firstAvailable.id !== model) {
        setModel(firstAvailable.id)
        // 如果切换了模型，更新初始模型引用（避免后续再次自动切换）
        if (isInitialModel) {
          initialModelRef.current = firstAvailable.id
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, uploadedImages.length, modelsLoading, availableModels.length])

  // 处理从 URL 设置参考图片
  useEffect(() => {
    if (generatedImageToSetAsReference) {
      const setImageFromUrl = async () => {
        try {
          let blob;
          
          // 检查是否是 data URL
          if (generatedImageToSetAsReference.startsWith('data:')) {
            // 直接使用 data URL
            const response = await fetch(generatedImageToSetAsReference);
            blob = await response.blob();
          } else {
            // 普通 URL
            const response = await fetch(generatedImageToSetAsReference);
            blob = await response.blob();
          }
          
          return new Promise<void>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (event) => {
              if (event.target?.result) {
                const base64String = event.target.result.toString().split(',')[1];
                
                // 创建图片对象以获取尺寸
                const img = new window.Image();
                img.onload = () => {
                  const ratio = normalizeAspectRatio(img.width, img.height);
                  const targetPixels = getTargetPixels(false);
                  const { width: finalWidth, height: finalHeight } = getDimensionsByPixels(targetPixels, ratio);

                  setIsHighResolution(false);
                  setAspectRatio(ratio);
                  setWidth(finalWidth);
                  setHeight(finalHeight);

                  // 更新父组件中的图片数据（使用无前缀的 base64）
                  const nextImageCount = uploadedImages.length + 1
                  setUploadedImages((prev: string[]) => [...prev, base64String]);
                  switchToReferenceImageDefaultModel(nextImageCount);
                  
                  // 添加小延迟确保状态更新完成
                  setTimeout(() => {
                    resolve();
                  }, 100);
                };
                img.src = event.target.result as string;
              } else {
                reject(new Error('Failed to read image'));
              }
            };
            reader.onerror = () => reject(new Error('Failed to read image'));
            reader.readAsDataURL(blob);
          });
        } catch (error) {
          console.error('Error setting image from URL:', error);
        }
      };

      setImageFromUrl();
    }
  }, [generatedImageToSetAsReference, setWidth, setHeight, setUploadedImages]);

  return (
    <div className={embedded ? 'space-y-6' : 'relative bg-white/95 backdrop-blur-xl rounded-3xl shadow-2xl lg:p-6 p-3 border border-orange-400/40 flex flex-col'}>
      {!embedded && (
        <>
          <div className="absolute inset-0 bg-gradient-to-br from-orange-100/10 to-amber-100/10 rounded-3xl"></div>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_120%,rgba(249,115,22,0.1),rgba(255,255,255,0))] shadow-orange-400/20 rounded-3xl"></div>
        </>
      )}
      <div className={`${embedded ? '' : 'relative '}space-y-6 flex flex-col`}>
        <div className="space-y-6">
          {/* 上传图片区域（仅支持图生图模型时显示） */}
          {renderImageUploadSection()}

          {/* 模型选择区域 */}
          <div className="pt-1">
            <div>
              <label htmlFor="model" className="flex items-center text-sm font-medium text-gray-900 mb-3">
                <img src="/form/models.svg" alt="Model" className="w-5 h-5 mr-2 text-gray-900 [&>path]:fill-current" />
                {t('form.model.label')}
              </label>
              <ModelDropdown
                value={model}
                models={filteredModels}
                loading={modelsLoading}
                disabled={isGenerating}
                loadingText={t('form.model.loading')}
                emptyText={t('form.model.noModelsAvailable')}
                fallbackImage="/models/Qwen-Image.jpg"
                onChange={setModel}
                canSelect={(modelOption) => modelOption.isAvailable || modelOption.id === 'Qwen-Image-Edit'}
                getDescription={getModelDescription}
                getUnavailableText={(modelOption) => uploadedImages.length > 0
                  ? (
                    modelOption.use_i2i
                      ? t('error.validation.modelNotAvailable.maxImagesExceeded', { maxImages: modelOption.maxImages || 1 })
                      : t('error.validation.modelNotAvailable.notSupportReference')
                  )
                  : t('error.validation.modelNotAvailable.needReference')
                }
                renderTags={(modelOption) => (
                  <>
                    {modelOption.use_t2i && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-xs font-medium bg-gradient-to-r from-blue-600/30 to-cyan-600/30 text-cyan-900 border border-cyan-500/40">
                        {t('form.model.tags.textToImage')}
                      </span>
                    )}
                    {modelOption.use_i2i && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-xs font-medium bg-gradient-to-r from-purple-600/30 to-pink-600/30 text-pink-900 border border-pink-500/40">
                        {t('form.model.tags.imageToImage')}
                      </span>
                    )}
                    {modelOption.tags && modelOption.tags.map((tag: string) => {
                      const tagLabel = getTagLabel(tag)
                      if (!tagLabel) return null

                      return (
                        <span key={tag} className={`inline-flex max-w-full items-center truncate px-1.5 py-0.5 rounded-full text-xs font-medium border ${getTagStyle(tag)}`}>
                          {tagLabel}
                        </span>
                      )
                    })}
                  </>
                )}
              />
            </div>
          </div>

          {/* 高级设置区域 */}
          <div className="pt-1">
            <div className="space-y-5 sm:space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {(supportsHighSteps || supportsHighResolutionOption) && (
                  <div>
                    <div className="flex items-center justify-between mb-2.5 sm:mb-3">
                      <label className="flex items-center text-sm font-medium text-gray-900">
                        <img src="/form/steps.svg" alt="Quality" className="w-5 h-5 mr-2 text-gray-900 [&>path]:fill-current" />
                        启用高质量
                      </label>
                      <button
                        type="button"
                        onClick={handleHighQualityToggle}
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-amber-400 focus:ring-offset-2 sm:h-6 sm:w-11 ${
                          isHighQualityEnabled ? 'bg-amber-500' : 'bg-gray-300'
                        }`}
                        disabled={status === 'loading' || isGenerating}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform sm:h-4 sm:w-4 ${
                            isHighQualityEnabled ? 'translate-x-5 sm:translate-x-6' : 'translate-x-0.5 sm:translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                    <p className="text-xs sm:text-sm text-gray-600/80 leading-5">
                      {model === 'nano-banana-2'
                        ? '默认使用 1K，开启后使用 4K，消耗更多积分'
                        : isGptImage2Model(model)
                        ? '默认使用 1K，开启后使用高质量，消耗更多积分'
                        : '提供更高的生成质量，但也会花费少许积分'}
                    </p>
                    {stepsError && (
                      <p className="mt-1 text-sm text-red-400">{stepsError}</p>
                    )}
                  </div>
                )}

                {/* 生成数量调节 - 仅登录用户可见 */}
                {status === 'authenticated' && (
                  <div>
                    <label htmlFor="batch_size" className="flex items-center text-sm font-medium text-gray-900 mb-3">
                      <img src="/form/generation-number.svg" alt="Batch Size" className="w-5 h-5 mr-2 text-gray-900 [&>path]:fill-current" />
                      {t('form.batch_size.label')}
                    </label>
                    <div className="relative flex items-center bg-white/50 backdrop-blur-sm border border-amber-400/40 rounded-xl focus-within:ring-2 focus-within:ring-amber-400/50 focus-within:border-amber-400/50 shadow-inner transition-all duration-300">
                      <input
                        type="number"
                        id="batch_size"
                        value={batch_size}
                        onChange={(e) => setBatchSize(Number(e.target.value))}
                        className="w-full bg-transparent text-center text-gray-900 border-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        min="1"
                        max="2"
                        disabled={isGenerating}
                        ref={batchSizeRef}
                      />
                      <div className="flex items-center border-l border-orange-400/30">
                        <button
                          type="button"
                          onClick={() => setBatchSize(Math.max(1, batch_size - 1))}
                          className="px-3 text-gray-700 hover:text-gray-900 disabled:opacity-50 h-full flex items-center justify-center transition-colors"
                          disabled={isGenerating || batch_size <= 1}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBatchSize(Math.min(2, batch_size + 1))}
                          className="px-3 text-gray-700 hover:text-gray-900 disabled:opacity-50 h-full flex items-center justify-center transition-colors"
                          disabled={isGenerating || batch_size >= 2}
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                          </svg>
                        </button>
                      </div>
                    </div>
                    <p className="mt-2 text-sm text-gray-600/80">{t('form.batch_size.hint')}</p>
                    {batchSizeError && (
                      <p className="mt-1 text-sm text-red-400">{batchSizeError}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {isGenerating && !isQueuing && (
          <div className="mt-6">
            <div className="flex justify-between items-center mb-2">
              <span className="text-gray-900">{t('form.progress.title')}</span>
              <span className="text-gray-700">
                {t('form.progress.estimatedTime')}: {Math.ceil(estimatedTime)} {t('form.progress.seconds')}
              </span>
            </div>
            <div className="w-full h-2 bg-white/50 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-orange-500 to-amber-500 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-2 text-sm text-gray-700/80 text-right">
              {progress < 20 ? t('form.progress.status.initializing') :
               progress < 90 ? t('form.progress.status.processing') :
               t('form.progress.status.finalizing')}
            </div>
          </div>
        )}
      </div>
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  )
} 
