import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useDropzone } from 'react-dropzone';
import { GoogleGenAI } from "@google/genai";
import { Image as ImageIcon, Sparkles, Download, X, Lock } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

import logo from './assets/images/input_file_1.png';

// Status of the editing process
enum Status {
  IDLE = 'idle',
  PROCESSING = 'processing',
  DONE = 'done',
  ERROR = 'error'
}

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [processedUrl, setProcessedUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(Status.IDLE);
  const [errorStatus, setErrorStatus] = useState<string | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return sessionStorage.getItem('corp_auth') === 'true';
  });
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState(false);

  const CORP_PASSWORD = 'raif'; // Вы можете изменить пароль здесь
  const PLACEHOLDER_IMAGE_URL = 'https://lh3.googleusercontent.com/d/1A5N9Y4-LIUUltpnk1GW_nzf7cluNJk9R';
  const ORIGINAL_PLACEHOLDER_URL = 'https://lh3.googleusercontent.com/d/1GN-yb-Mdw2njBffn5s0H5i50is3pZNgQ';

  const [processingStep, setProcessingStep] = useState(0);
  const processingTexts = [
    "Идет процесс обработки, кадрируем",
    "Идет процесс обработки, кадрируем, меняем фон",
    "Идет процесс обработки, кадрируем, меняем фон, и добавим легкую ретушь"
  ];

  useEffect(() => {
    let interval: number | undefined;
    if (status === Status.PROCESSING) {
      setProcessingStep(0);
      interval = window.setInterval(() => {
        setProcessingStep(prev => (prev < processingTexts.length - 1 ? prev + 1 : prev));
      }, 3000);
    }
    return () => clearInterval(interval);
  }, [status]);

  const handleAuth = (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordInput.toLowerCase() === CORP_PASSWORD.toLowerCase()) {
      setIsAuthenticated(true);
      sessionStorage.setItem('corp_auth', 'true');
      setAuthError(false);
    } else {
      setAuthError(true);
      setPasswordInput('');
    }
  };

  // Initialize Gemini
  const aiRef = useRef<any>(null);

  useEffect(() => {
    if (process.env.GEMINI_API_KEY) {
      aiRef.current = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    }
  }, []);

  const onDrop = useCallback((acceptedFiles: File[]) => {
    const selectedFile = acceptedFiles[0];
    if (selectedFile) {
      setFile(selectedFile);
      const url = URL.createObjectURL(selectedFile);
      setOriginalUrl(url);
      setProcessedUrl(null);
      setStatus(Status.IDLE);
      setErrorStatus(null);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'image/jpeg': [],
      'image/png': [],
      'image/webp': []
    },
    multiple: false
  } as any);

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const base64 = (reader.result as string).split(',')[1];
        resolve(base64);
      };
      reader.onerror = error => reject(error);
    });
  };

  const [tokens, setTokens] = useState<number>(() => {
    const saved = localStorage.getItem('corp_tokens_daily');
    const savedTime = localStorage.getItem('corp_refill_time_daily');
    const now = Date.now();
    
    if (savedTime && now >= parseInt(savedTime)) {
      return 3;
    }
    return saved ? parseInt(saved) : 3;
  });

  const getNextMidnight = () => {
    const now = new Date();
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    return midnight.getTime();
  };

  const [nextRefill, setNextRefill] = useState<number>(() => {
    const saved = localStorage.getItem('corp_refill_time_daily');
    return saved ? parseInt(saved) : getNextMidnight();
  });
  const [timeToRefill, setTimeToRefill] = useState<string>('00:00:00');

  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      if (now >= nextRefill) {
        setTokens(3);
        const newRefill = getNextMidnight();
        setNextRefill(newRefill);
        localStorage.setItem('corp_tokens_daily', '3');
        localStorage.setItem('corp_refill_time_daily', newRefill.toString());
      }

      const diff = nextRefill - now;
      if (diff > 0) {
        const hours = Math.floor(diff / 3600000);
        const mins = Math.floor((diff % 3600000) / 60000);
        const secs = Math.floor((diff % 60000) / 1000);
        setTimeToRefill(`${hours}:${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [nextRefill]);

  useEffect(() => {
    localStorage.setItem('corp_tokens_daily', tokens.toString());
  }, [tokens]);

  const resizeImage = (file: File, maxWidth: number, maxHeight: number): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target?.result as string;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > maxWidth) {
              height *= maxWidth / width;
              width = maxWidth;
            }
          } else {
            if (height > maxHeight) {
              width *= maxHeight / height;
              height = maxHeight;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
        };
        img.onerror = reject;
      };
      reader.onerror = reject;
    });
  };

  const processImage = async () => {
    if (!file || !aiRef.current) return;

    if (tokens <= 0) {
      setErrorStatus("Лимит на сегодня исчерпан. Пожалуйста, возвращайтесь завтра!");
      return;
    }

    setStatus(Status.PROCESSING);
    setErrorStatus(null);

    let retryCount = 0;
    const maxRetries = 3;

    const executeRequest = async () => {
      const base64Data = await resizeImage(file, 1024, 1024);
      
      const response = await aiRef.current.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: {
          parts: [
            {
              inlineData: {
                data: base64Data,
                mimeType: 'image/jpeg'
              }
            },
            {
              text: `TASK: Professional Corporate Portrait Transformation in "Raiffeisen" Studio Style.

CORE OBJECTIVE: Transform the input photo into a polished, high-end corporate headshot with 100% identity preservation.

STRICT TECHNICAL REQUIREMENTS:
1. IMAGE OUTPUT: Return ONLY the resulting image binary. Edge-to-edge content. High resolution square 1:1.
2. BACKGROUND: 
   - Replace background with a semi-matte, slightly textured corporate studio backdrop.
   - COLOR: Cool Blue-Grey (Hex: #7C8395).
   - The separation between the subject and background must be exceptionally clean and professional.
3. LIGHTING:
   - Apply professional studio lighting (soft key light, gentle rim light).
   - Even illumination on the face, neutralizing harsh shadows from the original photo.
4. COMPOSITION & CROP:
   - FORMAT: 1:1 Square.
   - POSITION: Perfectly centered horizontally.
   - PROPORTIONS: The head should occupy approximately 45-50% of the vertical height.
   - CROP: Shoulder-up corporate headshot.
5. IDENTITY & RETOUCHING:
   - IDENTITY: Absolutely 100% preservation of facial features, eye shape, and unique characteristics.
   - CLOTHING: Keep EXACT clothing from the original photo (do NOT change to suits if the original has a t-shirt).
   - RETOUCHING: Professional, natural-looking skin retouching. Smooth out blemishes while keeping natural skin texture. Remove dark circles under eyes and reduce glare.
   - SHARPNESS: Eyes and facial features must be sharp and clear.`
            }
          ]
        },
        config: {
          imageConfig: {
            aspectRatio: '1:1'
          }
        }
      });

      let resultBase64 = null;
      if (response.candidates && response.candidates[0] && response.candidates[0].content && response.candidates[0].content.parts) {
        for (const part of response.candidates[0].content.parts) {
          if (part.inlineData) {
            resultBase64 = part.inlineData.data;
            break;
          }
        }
      }

      if (resultBase64) {
        setProcessedUrl(`data:image/png;base64,${resultBase64}`);
        setStatus(Status.DONE);
        setTokens(prev => Math.max(0, prev - 1));
      } else {
        throw new Error('ИИ не вернул изображение');
      }
    };

    const attempt = async () => {
      try {
        await executeRequest();
      } catch (error: any) {
        console.error('Error processing image:', error);
        
        // Quota / Rate limit detection
        const errorMsg = error?.message || '';
        const errorStr = typeof error === 'object' ? JSON.stringify(error) : String(error);
        
        let isQuotaError = errorMsg.includes('429') || errorMsg.includes('quota') || errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || errorStr.includes('limit');
        
        // Try to detect 429 from JSON string message if it failed above
        if (!isQuotaError && typeof errorMsg === 'string' && errorMsg.startsWith('{')) {
          try {
            const parsed = JSON.parse(errorMsg);
            if (parsed?.error?.code === 429 || parsed?.error?.status === 'RESOURCE_EXHAUSTED') {
              isQuotaError = true;
            }
          } catch (e) { /* ignore parse error */ }
        }

        if (isQuotaError && retryCount < maxRetries) {
          retryCount++;
          // High intensity retry for free tier limits
          const delay = 5000 + (retryCount * 8000); 
          console.log(`AI limit reached. Waiting ${delay}ms before retry ${retryCount}/${maxRetries}...`);
          await new Promise(r => setTimeout(r, delay));
          return attempt(); 
        }

        setStatus(Status.ERROR);
        let finalMessage = 'Ошибка при обработке.';
        if (isQuotaError) {
          finalMessage = 'Сервис временно перегружен (лимит 429). Пожалуйста, подождите 2-5 минут и попробуйте снова. Дневные лимиты при этом не списываются.';
        } else if (error?.message) {
          // Try to clean up JSON message for display
          if (typeof error.message === 'string' && error.message.startsWith('{')) {
            try {
              const parsed = JSON.parse(error.message);
              finalMessage = parsed.error?.message || error.message;
            } catch (e) {
              finalMessage = error.message;
            }
          } else {
            finalMessage = error.message;
          }
        }
        setErrorStatus(finalMessage);
      }
    };

    await attempt();
  };

  const reset = () => {
    setFile(null);
    setOriginalUrl(null);
    setProcessedUrl(null);
    setStatus(Status.IDLE);
    setErrorStatus(null);
  };
  const LoadingIcon = () => (
    <div className="relative w-40 h-40 flex items-center justify-center">
      <div className="relative w-full h-full flex items-center justify-center opacity-20">
        <svg viewBox="0 0 100 100" className="w-full h-full text-[#FEE600]">
          <circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" strokeWidth="0.5" strokeDasharray="4 4" />
        </svg>
      </div>
      
      <div className="absolute inset-0 flex items-center justify-center">
             <div className="w-24 h-24 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center overflow-hidden shadow-2xl border border-white/30">
               <div className="relative w-16 h-16 flex items-center justify-center">
                 {/* Custom SVG mimicking the linked circles icon */}
                 <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full text-[#FEE600]">
                   {[...Array(8)].map((_, i) => (
                     <circle
                       key={i}
                       cx={50 + 25 * Math.cos((i * 45 * Math.PI) / 180)}
                       cy={50 + 25 * Math.sin((i * 45 * Math.PI) / 180)}
                       r="18"
                       fill="none"
                       stroke="currentColor"
                       strokeWidth="6"
                       className="opacity-80"
                     />
                   ))}
                 </svg>
                 <Sparkles className="w-6 h-6 text-[#FEE600] relative z-10 drop-shadow-[0_0_8px_rgba(254,230,0,0.5)]" />
               </div>
             </div>
      </div>

      {/* Decorative Glows */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#FEE60020] to-[#DC94DD20] blur-[100px] rounded-full pointer-events-none opacity-50" />
    </div>
  );

  const Logo = () => (
    <a 
      href="https://insider.raiffeisen.ru" 
      target="_blank" 
      rel="noopener noreferrer" 
      className="block hover:opacity-80 transition-opacity"
    >
      <img src={logo} alt="Logo" className="h-8 w-auto object-contain" />
    </a>
  );

  if (!isAuthenticated) {
    return (
      <div className="h-screen bg-[#F5F5F5] flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-[24px] p-10 shadow-[0px_2px_12px_rgba(0,0,0,0.04)] w-full max-w-md flex flex-col items-center"
        >
          <div className="mb-8">
            <Logo />
          </div>
          <h1 className="text-xl font-bold mb-2">Корпоративный фотогайд</h1>
          <p className="text-gray-400 text-sm mb-8 text-center font-medium">Закрытый инструмент</p>
          
          <form onSubmit={handleAuth} className="w-full flex flex-col gap-4">
            <div className="relative">
              <input 
                type="password" 
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="Введите пароль доступа"
                className={`w-full px-5 py-4 bg-gray-50 border ${authError ? 'border-red-500 bg-red-50' : 'border-gray-100'} rounded-xl focus:outline-none focus:border-[#2D2E32] transition-all font-medium`}
                autoFocus
              />
              <Lock className={`absolute right-5 top-1/2 -translate-y-1/2 w-5 h-5 ${authError ? 'text-red-400' : 'text-gray-300'}`} />
            </div>
            
            {authError && (
              <motion.p 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-red-500 text-xs font-semibold text-center"
              >
                Неверный пароль. Попробуйте еще раз.
              </motion.p>
            )}

            <button 
              type="submit"
              className="w-full py-4 bg-[#2D2E32] text-white rounded-xl font-bold text-base hover:bg-black transition-all shadow-[0px_2px_12px_rgba(0,0,0,0.04)] mt-2"
            >
              Войти
            </button>
          </form>
          <p className="mt-8 text-[10px] text-gray-400 font-medium">Team Marketing CIB</p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-[#F5F5F5] text-[#2D2E32] font-sans p-3 flex flex-col gap-3 overflow-hidden">
      {/* Header Card */}
      <header className="bg-white rounded-[24px] px-6 lg:px-10 py-3 lg:h-[100px] flex flex-col lg:flex-row items-center justify-between shrink-0 shadow-[0px_2px_12px_rgba(0,0,0,0.04)] transition-all gap-2 lg:gap-4">
        <div className="flex items-center justify-between w-full lg:w-auto">
          <Logo />
          <div className="text-xs text-gray-400 font-bold hidden xl:block ml-10">
            Корпоративный стиль
          </div>
          
          {/* Mobile Tokens Info (Visible only on mobile header) */}
          <div className="lg:hidden flex flex-col items-end gap-0.5">
             <div className="flex items-center gap-2">
                <span className="text-[8px] text-gray-400 font-medium">Вы можете обработать до 3-х фото в день.</span>
                <div className="flex gap-1">
                  {[...Array(3)].map((_, i) => (
                    <div key={i} className={`w-2 h-2 rounded-full ${i < tokens ? 'bg-[#91DCBE]' : 'bg-gray-100'}`} />
                  ))}
                </div>
                <span className="text-xs font-black text-[#2D2E32]">{tokens} / 3</span>
             </div>
             <div className="flex items-center gap-1.5 leading-none">
                <span className="text-[8px] text-gray-400">Лимиты обновятся через:</span>
                <span className="text-[10px] font-mono font-bold text-black">{timeToRefill}</span>
             </div>
          </div>
        </div>
        
        <div className="hidden lg:flex items-center gap-8">
          <span className="text-sm font-semibold whitespace-nowrap text-[#2B2D33]">Три простых шага</span>
          <div className="flex items-center gap-4">
            <a 
              href="https://docs.google.com/document/d/1sDZRXFnwzQRRrdH6Hz0kmKWcNVRKY-W3oH2eqxU3e6Y/edit?tab=t.0#heading=h.fqgtt5gcg3t1" 
              target="_blank" 
              rel="noopener noreferrer"
              className="flex items-center gap-3 hover:opacity-70 transition-opacity"
            >
              <span className="text-gray-400 font-medium text-sm">1</span>
              <span className="text-sm font-semibold whitespace-nowrap border-b border-[#2D2E32]">Сделать фото по гайдам</span>
            </a>
            
            <div className="flex items-center gap-1">
              <div className="w-1 h-1 bg-gray-300 rounded-full"></div>
              <div className="w-8 h-[1px] bg-gray-200"></div>
              <div className="w-1 h-1 bg-gray-300 rounded-full"></div>
            </div>

            <div className="flex items-center gap-3">
              <span className={file ? "text-gray-400 font-medium text-sm" : "text-gray-300 font-medium text-sm"}>2</span>
              <span className={`text-sm font-semibold whitespace-nowrap ${file ? 'text-[#2D2E32]' : 'text-gray-300'}`}>Загрузить фото</span>
            </div>

            <div className="flex items-center gap-1">
              <div className="w-1 h-1 bg-gray-300 rounded-full"></div>
              <div className="w-8 h-[1px] bg-gray-200"></div>
              <div className="w-1 h-1 bg-gray-300 rounded-full"></div>
            </div>

            <div className="flex items-center gap-3">
              <span className={status === Status.DONE ? "text-gray-400 font-medium text-sm" : "text-gray-300 font-medium text-sm"}>3</span>
              <span className={`text-sm font-semibold whitespace-nowrap ${status === Status.DONE ? 'text-[#2D2E32]' : 'text-gray-300'}`}>Отправить фото на согласование</span>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col gap-3 min-h-0 overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 flex-1 min-h-0 overflow-hidden">
          
          {/* Left Panel: Original */}
          <div className="bg-white rounded-[24px] lg:rounded-[32px] p-4 lg:p-8 flex flex-col min-h-0 shadow-[0px_2px_12px_rgba(0,0,0,0.04)] overflow-hidden">
            <div className="flex items-center gap-3 mb-4 lg:mb-6 shrink-0">
              <h2 className="text-gray-400 text-[10px] font-bold uppercase tracking-wider shrink-0">Оригинал</h2>
              <div className="h-[1px] bg-gray-100 flex-1"></div>
            </div>
            
            <div className="flex-1 flex flex-col items-center justify-center relative rounded-2xl bg-gray-50/30 overflow-hidden min-h-0">
               {originalUrl ? (
                 <img src={originalUrl} alt="Original" className="max-w-full max-h-full object-contain p-2" />
               ) : (
                 <div className="flex flex-col items-center text-center max-w-sm px-4">
                   <div className="w-10 lg:w-[70px] mb-5">
                     <img src={ORIGINAL_PLACEHOLDER_URL} alt="Original placeholder" className="w-full h-auto object-contain opacity-10 grayscale" />
                   </div>
                   <p className="text-sm leading-relaxed text-[#2B2D33] font-medium">
                     Загрузите свою фотографию, и мы заменим фон, подберем кадрирование и добавим легкую ретушь.
                   </p>
                 </div>
               )}
            </div>

            <div className="mt-4 shrink-0">
               {!file ? (
                 <div {...getRootProps()} className="cursor-pointer group">
                   <input {...getInputProps()} />
                   <button className="w-full py-3 lg:py-4 bg-[#2B2D33] text-white rounded-xl font-bold text-sm lg:text-base hover:bg-black transition-all flex items-center justify-center gap-3 shadow-[0px_2px_12px_rgba(0,0,0,0.04)]">
                      Загрузить фото
                   </button>
                   <p className="text-center text-[10px] text-gray-400 mt-2 font-medium">JPG, PNG до 10MB</p>
                 </div>
               ) : (
                 <div className="flex flex-col gap-2">
                    <button 
                      onClick={processImage}
                      disabled={status === Status.PROCESSING || tokens <= 0}
                      className="w-full py-3 lg:py-4 bg-[#2D2E32] text-white rounded-xl font-bold text-sm lg:text-base hover:bg-black transition-all flex items-center justify-center gap-3 shadow-[0px_2px_12px_rgba(0,0,0,0.04)] disabled:opacity-50"
                    >
                      {status === Status.PROCESSING ? 'Обрабатываю...' : tokens <= 0 ? 'Лимит исчерпан' : 'Начать обработку'}
                    </button>
                    <button 
                      onClick={reset}
                      className="w-full py-3 bg-white text-[#2D2E32] rounded-xl font-bold text-sm hover:bg-gray-50 transition-all border border-gray-100"
                    >
                      Загрузить другое фото
                    </button>
                 </div>
               )}
            </div>
          </div>

          {/* Right Panel: Result */}
          <div className={`gemini-border-container p-4 lg:p-8 flex flex-col min-h-0 shadow-[0px_2px_12px_rgba(0,0,0,0.04)] relative overflow-hidden bg-white rounded-[24px] lg:rounded-[32px]`}>
             {/* Animated Background for Processing */}
             <AnimatePresence>
               {status === Status.PROCESSING && (
                 <motion.div 
                   initial={{ opacity: 0 }}
                   animate={{ opacity: 1 }}
                   exit={{ opacity: 0 }}
                   className="absolute inset-0 z-0 overflow-hidden pointer-events-none"
                 >
                    <motion.div 
                      animate={{ 
                        x: [0, 40, -40, 0],
                        y: [0, -30, 30, 0],
                        scale: [1, 1.2, 0.8, 1]
                      }}
                      transition={{ duration: 15, repeat: Infinity, ease: "easeInOut" }}
                      className="absolute -top-[20%] -right-[20%] w-[100%] h-[100%] rounded-full blur-[120px]"
                      style={{ backgroundColor: '#FFED3973' }} 
                    />
                    <motion.div 
                      animate={{ 
                        x: [0, -50, 50, 0],
                        y: [0, 40, -40, 0],
                        scale: [1, 1.3, 0.7, 1]
                      }}
                      transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
                      className="absolute -bottom-[20%] -left-[20%] w-[100%] h-[100%] rounded-full blur-[120px]"
                      style={{ backgroundColor: '#FF9AE673' }}
                    />
                 </motion.div>
               )}
             </AnimatePresence>

             <div className="flex items-center gap-3 mb-4 lg:mb-6 relative z-10 shrink-0">
               <h2 className="text-gray-400 text-[10px] font-bold uppercase tracking-wider shrink-0">Результат</h2>
               <div className="h-[1px] bg-gray-50 flex-1"></div>
             </div>

             <div className="flex-1 flex flex-col items-center justify-center text-center relative min-h-0 overflow-hidden">
                  {status === Status.IDLE && !processedUrl && (
                    <div className="flex flex-col items-center">
                      <div className="w-[80px] mb-4">
                         <img src={PLACEHOLDER_IMAGE_URL} alt="Result placeholder" className="w-full h-auto object-contain opacity-10 grayscale" />
                      </div>
                      <p className="text-gray-400 text-sm font-medium">Результат будет здесь</p>
                    </div>
                  )}

                  {status === Status.PROCESSING && (
                    <div className="flex flex-col items-center relative z-10 px-6">
                      <motion.div 
                        animate={{ 
                          rotate: 360,
                          scale: [1, 1.05, 1],
                        }}
                        transition={{ 
                          rotate: { duration: 8, repeat: Infinity, ease: "linear" },
                          scale: { duration: 2, repeat: Infinity, ease: "easeInOut" }
                        }}
                        className="w-[80px] mb-6 relative"
                      >
                         <img 
                           src={PLACEHOLDER_IMAGE_URL} 
                           alt="Processing" 
                           className="w-full h-auto object-contain" 
                           style={{ 
                             filter: 'sepia(100%) saturate(300%) hue-rotate(350deg) brightness(1.1)' 
                           }} 
                         />
                      </motion.div>
                      <p className="mt-4 text-xs lg:text-sm font-medium text-[#2D2E32] max-w-[240px] leading-relaxed min-h-[40px]">
                        {processingTexts[processingStep]}
                      </p>
                    </div>
                  )}

                  {status === Status.DONE && processedUrl && (
                    <div className="w-full h-full flex items-center justify-center p-2 min-h-0">
                      <img src={processedUrl} alt="Result" className="max-h-full max-w-full object-contain rounded-xl shadow-[0px_2px_12px_rgba(0,0,0,0.04)]" />
                    </div>
                  )}

                  {status === Status.ERROR && (
                    <div className="flex flex-col items-center text-red-500">
                      <div className="w-14 h-14 bg-red-50 rounded-full flex items-center justify-center mb-4 shadow-[0px_2px_12px_rgba(0,0,0,0.04)]">
                         <X className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-semibold mb-1">Ожидание ИИ</p>
                      <p className="text-[10px] text-red-400 max-w-[220px] leading-tight">{errorStatus}</p>
                    </div>
                  )}
             </div>

             <div className="mt-6 shrink-0 h-[56px]">
                {processedUrl && (
                  <a 
                   href={processedUrl} 
                   download="corp-photo.png"
                   className="w-full py-4 bg-[#FFEB3B] text-[#2D2E32] rounded-xl font-bold text-base hover:brightness-95 transition-all flex items-center justify-center gap-3 shadow-[0px_2px_12px_rgba(0,0,0,0.04)]"
                  >
                     <Download className="w-5 h-5" />
                     Скачать
                  </a>
                )}
             </div>
          </div>
        </div>

        {/* Info Section / Footer */}
        <div className="bg-white rounded-[24px] lg:rounded-[32px] p-4 lg:p-8 shadow-[0px_2px_12px_rgba(0,0,0,0.04)] shrink-0 relative overflow-hidden">
           <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-3 lg:gap-6 relative z-10">
              <div className="flex-1">
                <h3 className="text-[11px] lg:text-sm font-bold mb-2 lg:mb-4 text-[#2B2D33]">Задать вопросы о гайде, съемке и отправка фото на согласование можно команде маркетинга CIB:</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 lg:gap-4">
                    <div className="flex items-start gap-2 lg:gap-3">
                      <div className="w-1 h-1 rounded-full bg-gray-300 mt-2 flex-shrink-0"></div>
                      <div>
                          <p className="font-semibold text-[#2B2D33] text-[11px] lg:text-sm mb-0.5">Диана Кудымова</p>
                          <p className="text-gray-500 text-[10px] lg:text-xs mb-1">старший менеджер по B2B-маркетингу</p>
                          <a href="mailto:diana.kudymova@raif.ru" className="text-[10px] lg:text-xs font-bold border-b border-gray-300 hover:border-[#2D2E32] transition-all text-[#2B2D33]">diana.kudymova@raif.ru</a>
                      </div>
                    </div>
                    <div className="flex items-start gap-2 lg:gap-3">
                      <div className="w-1 h-1 rounded-full bg-gray-300 mt-2 flex-shrink-0"></div>
                      <div>
                          <p className="font-semibold text-[#2B2D33] text-[11px] lg:text-sm mb-0.5">Мариам Саруханян</p>
                          <p className="text-gray-500 text-[10px] lg:text-xs mb-1">стажер</p>
                          <a href="mailto:mariam.sarukhanyan@raif.ru" className="text-[10px] lg:text-xs font-bold border-b border-gray-300 hover:border-[#2D2E32] transition-all">mariam.sarukhanyan@raif.ru</a>
                      </div>
                    </div>
                </div>
              </div>

              <div className="lg:flex flex-col items-end gap-1 bg-gray-50/80 backdrop-blur-sm p-4 rounded-2xl border border-gray-100 min-w-[260px] hidden">
                 <div className="flex items-center gap-3 w-full justify-between">
                    <span className="text-[10px] text-[#2B2D33] font-normal">Вы можете обработать до 3-х фото в день.</span>
                    <div className="flex items-center gap-1.5 ml-2">
                      <div className="flex gap-1">
                        {[...Array(3)].map((_, i) => {
                          let dotColor = 'bg-gray-200';
                          if (i < tokens) {
                            if (tokens === 3) dotColor = 'bg-[#91DCBE]';
                            else if (tokens === 2) dotColor = 'bg-[#FEE600]';
                            else if (tokens === 1) dotColor = 'bg-[#FAB473]';
                          }
                          return (
                            <div 
                              key={i} 
                              className={`w-3 h-3 rounded-full transition-colors duration-500 ${dotColor}`}
                            />
                          );
                        })}
                      </div>
                      <span className="text-sm font-black text-[#2D2E32] ml-1">{tokens} / 3</span>
                    </div>
                 </div>
                 <div className="flex items-center gap-3 w-full justify-between mt-1">
                    <span className="text-[10px] text-gray-400 font-normal">Лимиты обновятся через:</span>
                    <span className="text-xs font-mono font-bold text-gray-600 bg-white px-3 py-1 rounded-lg shadow-sm border border-gray-100">
                      {tokens > 0 ? timeToRefill : `Завтра (${timeToRefill})`}
                    </span>
                 </div>
                 <p className="text-[9px] text-gray-400 mt-1 italic tracking-tight text-left w-full">
                   {tokens > 0 
                     ? `Вы можете обработать еще ${tokens} фото сегодня` 
                     : "Лимит на сегодня исчерпан. Возвращайтесь завтра!"
                   }
                 </p>
              </div>
           </div>
           
           {/* Subtle background decoration */}
           <div className="absolute right-0 top-0 w-32 h-32 bg-gradient-to-bl from-[#FEE60005] to-transparent rounded-full pointer-events-none"></div>
        </div>
      </main>
    </div>
  );
}
