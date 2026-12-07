// Download / share helpers with fallbacks for mobile browsers.
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function canShareFiles(blob, filename) {
  try {
    const file = new File([blob], filename, { type: blob.type });
    return !!(navigator.canShare && navigator.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

export async function shareBlob(blob, filename, title) {
  const file = new File([blob], filename, { type: blob.type });
  await navigator.share({ files: [file], title });
}

// Last-resort: open the image in a new tab so the user can long-press → Save image.
export function openBlobInNewTab(blob) {
  const url = URL.createObjectURL(blob);
  const w = window.open(url, '_blank', 'noopener');
  if (!w) window.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}
