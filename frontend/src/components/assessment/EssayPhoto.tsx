'use client';

import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import apiClient from '@/services/api-client';

export function EssayPhoto({ path }: { path: string }) {
  const [retry, setRetry] = useState(0);
  const [photo, setPhoto] = useState<{ path: string; url?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    apiClient.get<Blob>(path, { responseType: 'blob', signal: controller.signal, suppressErrorToast: true })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(data);
        setPhoto({ path, url });
      }).catch(() => { if (!controller.signal.aborted) setPhoto({ path }); });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, retry]);

  if (photo?.path !== path) return <p role="status" className="py-2 text-sm">جارٍ تحميل صورة الإجابة…</p>;
  if (!photo.url) return (
    <button type="button" className="min-h-11 text-sm font-bold underline" onClick={() => {
      setPhoto(undefined);
      setRetry(retry + 1);
    }}>تعذر عرض الصورة. أعد المحاولة</button>
  );
  return (
    <a href={photo.url} target="_blank" rel="noopener noreferrer" className="my-2 block text-center">
      {/* The authenticated response is a short-lived local blob. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt="صورة الإجابة المقالية" className="mx-auto max-h-96 max-w-full rounded-lg object-contain" />
      <span className="inline-flex min-h-11 items-center gap-2 text-sm font-bold underline">
        فتح الصورة بالحجم الكامل <ExternalLink size={16} aria-hidden />
      </span>
    </a>
  );
}
