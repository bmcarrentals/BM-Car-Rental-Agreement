import React from 'react';
import { Camera, Trash2, Upload } from 'lucide-react';
import type { UploadedDocImage } from '../types/agreement';

interface IdPhotoUploaderProps {
  images: UploadedDocImage[];
  onChange: (next: UploadedDocImage[]) => void;
  labels: {
    idFront: string;
    idBack: string;
    passportPhoto: string;
    licencePhoto: string;
    upload: string;
    remove: string;
  };
}

const SLOTS: Array<{ key: UploadedDocImage['label']; labelKey: keyof IdPhotoUploaderProps['labels'] }> = [
  { key: 'id_front', labelKey: 'idFront' },
  { key: 'id_back', labelKey: 'idBack' },
  { key: 'passport', labelKey: 'passportPhoto' },
  { key: 'licence', labelKey: 'licencePhoto' },
];

async function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxSide = 960;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function IdPhotoUploader({ images, onChange, labels }: IdPhotoUploaderProps) {
  const handleFile = async (slot: UploadedDocImage['label'], file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await compressImage(file);
      const filtered = images.filter((img) => img.label !== slot);
      const entry: UploadedDocImage = {
        id: `doc_${Date.now()}_${slot}`,
        label: slot,
        dataUrl,
        name: file.name,
        addedAt: new Date().toISOString(),
      };
      onChange([...filtered, entry]);
    } catch (err) {
      console.error(err);
    }
  };

  const handleRemove = (slot: UploadedDocImage['label']) => {
    onChange(images.filter((img) => img.label !== slot));
  };

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {SLOTS.map(({ key, labelKey }) => {
        const existing = images.find((img) => img.label === key);
        const inputId = `doc-upload-${key}`;
        return (
          <div
            key={key}
            className="rounded-xl border border-dashed border-bm-border bg-bm-field/60 p-2.5 flex flex-col gap-2"
          >
            <span className="text-xs font-semibold text-bm-navy truncate">
              {labels[labelKey]}
            </span>

            {existing ? (
              <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-white border border-bm-border">
                <img
                  src={existing.dataUrl}
                  alt={labels[labelKey]}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => handleRemove(key)}
                  aria-label={`${labels.remove} ${labels[labelKey]}`}
                  className="absolute top-1.5 end-1.5 w-7 h-7 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-red-700 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <label
                htmlFor={inputId}
                className="aspect-[4/3] w-full rounded-lg bg-white border border-bm-border/80 flex flex-col items-center justify-center gap-1.5 text-bm-muted hover:text-bm-teal hover:border-bm-teal transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-1">
                  <Camera className="w-4 h-4" />
                  <Upload className="w-3.5 h-3.5" />
                </div>
                <span className="text-[11px] font-medium whitespace-nowrap">{labels.upload}</span>
              </label>
            )}

            <input
              id={inputId}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                void handleFile(key, file);
                e.currentTarget.value = '';
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
