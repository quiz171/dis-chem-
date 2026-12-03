import { useState } from 'react';
import { Package } from 'lucide-react';

interface ProductThumbnailProps {
  imageUrl?: string;
  alt: string;
  size?: 'sm' | 'md' | 'lg';
}

export function ProductThumbnail({ imageUrl, alt, size = 'md' }: ProductThumbnailProps) {
  const [hasError, setHasError] = useState(false);

  const sizeClasses =
    size === 'sm'
      ? 'h-11 w-11'
      : size === 'lg'
        ? 'h-20 w-20 sm:h-24 sm:w-24'
        : 'h-14 w-14';

  if (!imageUrl || hasError) {
    return (
      <div
        className={`${sizeClasses} shrink-0 rounded-lg border border-slate-200 bg-emerald-50/40 flex items-center justify-center text-[#007A33]`}
        aria-label={alt}
      >
        <Package className={size === 'sm' ? 'h-5 w-5' : 'h-6 w-6'} strokeWidth={1.75} />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClasses} shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white flex items-center justify-center`}
    >
      <img
        src={imageUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
}
