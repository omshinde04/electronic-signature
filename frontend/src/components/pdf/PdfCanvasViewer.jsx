'use client';

import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '@/components/ui/button';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

/**
 * Client-only PDF.js canvas renderer fetching bytes securely with cookies when needed.
 */
export default function PdfCanvasViewer({ url, withCredentials = true }) {
  const canvasRef = useRef(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!url) return undefined;
    let cancelled = false;
    let loadedTask = null;

    async function loadPdf() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(url, {
          credentials: withCredentials ? 'include' : 'omit',
        });
        if (!res.ok) {
          throw new Error(`Unable to load PDF (${res.status})`);
        }
        const arrayBuffer = await res.arrayBuffer();
        if (cancelled) return;

        loadedTask = pdfjsLib.getDocument({ data: arrayBuffer });
        const doc = await loadedTask.promise;
        if (cancelled) {
          await doc.destroy();
          return;
        }
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        setPageNumber(1);
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Failed to render PDF');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadPdf();

    return () => {
      cancelled = true;
      if (loadedTask) {
        loadedTask.destroy().catch(() => {});
      }
    };
  }, [url, withCredentials]);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return undefined;
    let renderTask = null;
    let cancelled = false;

    async function renderPage() {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const context = canvas.getContext('2d');
        const outputScale = window.devicePixelRatio || 1;

        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null;
        renderTask = page.render({ canvasContext: context, transform, viewport });
        await renderTask.promise;
      } catch (err) {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setError(err.message || 'Error rendering page');
        }
      }
    }

    renderPage();

    return () => {
      cancelled = true;
      if (renderTask) {
        renderTask.cancel();
      }
    };
  }, [pdfDoc, pageNumber, scale]);

  return (
    <div className="rounded-lg border border-border bg-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-white px-4 py-2 rounded-t-lg">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pageNumber <= 1 || loading}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="text-xs font-medium text-slate-600">
            Page {numPages > 0 ? pageNumber : 0} of {numPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pageNumber >= numPages || loading}
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={scale <= 0.6}
            onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))}
          >
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="text-xs font-medium text-slate-600 w-12 text-center">
            {Math.round(scale * 100)}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={scale >= 2}
            onClick={() => setScale((s) => Math.min(2, Number((s + 0.15).toFixed(2))))}
          >
            <ZoomIn className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="flex min-h-[420px] items-start justify-center overflow-auto p-6">
        {loading ? (
          <p className="text-sm text-muted-foreground mt-20">Rendering PDF preview...</p>
        ) : error ? (
          <p className="text-sm text-red-600 mt-20">{error}</p>
        ) : (
          <canvas ref={canvasRef} className="rounded shadow-md bg-white" />
        )}
      </div>
    </div>
  );
}
