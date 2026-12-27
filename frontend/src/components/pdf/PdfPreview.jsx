'use client';

import dynamic from 'next/dynamic';

const PdfCanvasViewer = dynamic(() => import('./PdfCanvasViewer'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[460px] items-center justify-center rounded-lg border border-border bg-slate-100 text-sm text-muted-foreground">
      Initializing PDF viewer...
    </div>
  ),
});

export function PdfPreview({ url, withCredentials = true }) {
  return <PdfCanvasViewer url={url} withCredentials={withCredentials} />;
}
