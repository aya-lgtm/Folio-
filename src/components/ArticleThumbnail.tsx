import { useState } from 'react';
import { Package } from 'lucide-react';

interface ArticleThumbnailProps {
  src?: string;
  alt: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  onClick?: () => void;
}

const SIZE_CLASSES = {
  xs: 'w-8 h-8 rounded-md',
  sm: 'w-10 h-10 rounded-lg',
  md: 'w-11 h-11 rounded-lg',
  lg: 'w-20 h-20 rounded-xl',
} as const;

const ICON_CLASSES = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-4 h-4',
  lg: 'w-6 h-6',
} as const;

export function ArticleThumbnail({
  src,
  alt,
  size = 'sm',
  onClick,
}: ArticleThumbnailProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const cleanSrc = (src || '').trim();
  const hasValidImage = Boolean(cleanSrc) && failedSrc !== cleanSrc;

  const content = hasValidImage ? (
    <img
      key={cleanSrc}
      src={cleanSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(cleanSrc)}
      className="w-full h-full object-cover"
    />
  ) : (
    <Package className={`${ICON_CLASSES[size]} text-slate-400`} />
  );

  const baseClass = `${SIZE_CLASSES[size]} border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0`;

  if (onClick && hasValidImage) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        title="Agrandir la photo"
        className={`${baseClass} hover:border-blue-700 transition-colors cursor-pointer`}
      >
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}
