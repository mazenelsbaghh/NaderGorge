'use client';

import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { EssayPhoto } from '@/components/assessment/EssayPhoto';

export function EssayPhotoInput({ kind = 'exams', attemptId, photoId, busy, disabled, onChange }: {
  kind?: 'homework' | 'exams'; attemptId: string; photoId?: string; busy: boolean; disabled: boolean; onChange: (file: File | null) => void;
}) {
  return (
    <div className="mt-3 space-y-2">
      <p className="text-sm font-bold text-muted-foreground">ممكن ترفق صورة واحدة مع إجابتك أو بدل الكتابة. المدرس هيصحّحها يدويًا.</p>
      {photoId && <EssayPhoto path={`/${kind}/attempts/${attemptId}/photos/${photoId}`} />}
      <div className="flex flex-wrap gap-2">
        {[true, false].map(camera => (
          <label key={String(camera)} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-border px-3 text-sm font-black text-primary focus-within:ring-2 focus-within:ring-primary has-disabled:opacity-50">
            {camera ? <Camera size={18} aria-hidden /> : <ImagePlus size={18} aria-hidden />}
            {camera ? 'تصوير الإجابة' : 'اختيار صورة'}
            <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp"
              capture={camera ? 'environment' : undefined} disabled={disabled || busy}
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) onChange(file);
              }} />
          </label>
        ))}
        {photoId && <button className="inline-flex min-h-11 items-center gap-2 px-2 text-sm font-bold text-destructive" disabled={disabled || busy}
          type="button" onClick={() => onChange(null)}><Trash2 size={16} aria-hidden />حذف الصورة</button>}
      </div>
      {busy && <p role="status" className="text-sm font-bold">جارٍ رفع الصورة…</p>}
    </div>
  );
}
