export function downloadBlob(blob: Blob, filename: string, delay = 2000) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = filename;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), delay);
  }
}

export function downloadJson(data: unknown, filename: string, delay?: number) {
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), filename, delay);
}
