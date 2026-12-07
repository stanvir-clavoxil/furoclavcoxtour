import { useState } from 'react';
import { AssetPlaceholder } from './Ui';

// Shows an approved campaign image, or a clear "coming soon" placeholder
// if the file has not been published yet. Never substitutes other artwork.
export default function AssetImage({ src, alt, placeholder, aspect = 'aspect-square', className = '', imgClassName = '', testId }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <AssetPlaceholder label={placeholder} aspect={aspect} className={className} testId={testId ? `${testId}-missing` : undefined} />;
  return (
    <div className={`${aspect} w-full overflow-hidden rounded-xl checker ${className}`}>
      <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)}
           data-testid={testId} className={`h-full w-full object-contain ${imgClassName}`} />
    </div>
  );
}
