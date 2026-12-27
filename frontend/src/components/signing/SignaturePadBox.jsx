'use client';

import { useEffect, useRef, useState } from 'react';
import SignaturePad from 'signature_pad';
import { Eraser, PenTool, Type } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const FONT_STYLE_MAP = {
  cursive: 'italic font-serif tracking-wide',
  serif: 'font-serif font-semibold',
  sans: 'italic font-sans font-bold',
};

/**
 * Dual-mode electronic signature capture widget (Drawn PNG via signature_pad or Typed).
 */
export function SignaturePadBox({
  defaultMethod = 'DRAWN',
  defaultName = '',
  submitting = false,
  onSubmitSignature,
}) {
  const canvasRef = useRef(null);
  const padRef = useRef(null);

  const [method, setMethod] = useState(defaultMethod === 'TYPED' ? 'TYPED' : 'DRAWN');
  const [typedText, setTypedText] = useState(defaultName);
  const [fontFamily, setFontFamily] = useState('cursive');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (method !== 'DRAWN' || !canvasRef.current) return undefined;

    const canvas = canvasRef.current;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(rect.width, 320) * ratio;
    canvas.height = 160 * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);

    const pad = new SignaturePad(canvas, {
      minWidth: 1,
      maxWidth: 2.5,
      penColor: '#0f172a',
    });
    padRef.current = pad;

    return () => {
      pad.off();
      padRef.current = null;
    };
  }, [method]);

  function handleClear() {
    setLocalError('');
    padRef.current?.clear();
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setLocalError('');

    if (!consentAccepted) {
      setLocalError('Please confirm your consent to sign electronically.');
      return;
    }

    if (method === 'DRAWN') {
      if (!padRef.current || padRef.current.isEmpty()) {
        setLocalError('Please draw your signature inside the box before submitting.');
        return;
      }
      const dataUrl = padRef.current.toDataURL('image/png');
      await onSubmitSignature({ method: 'DRAWN', dataUrl, consentAccepted: true });
      return;
    }

    if (!typedText.trim() || typedText.trim().length < 2) {
      setLocalError('Please enter your full name (at least 2 characters).');
      return;
    }

    await onSubmitSignature({
      method: 'TYPED',
      typedText: typedText.trim(),
      fontFamily,
      consentAccepted: true,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-2 rounded-md bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => {
            setMethod('DRAWN');
            setLocalError('');
          }}
          className={`flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
            method === 'DRAWN' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <PenTool className="h-3.5 w-3.5" />
          Draw Signature
        </button>
        <button
          type="button"
          onClick={() => {
            setMethod('TYPED');
            setLocalError('');
          }}
          className={`flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors ${
            method === 'TYPED' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Type className="h-3.5 w-3.5" />
          Type Signature
        </button>
      </div>

      {method === 'DRAWN' ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Draw inside the box</Label>
            <Button type="button" variant="ghost" size="sm" onClick={handleClear}>
              <Eraser className="h-3.5 w-3.5" />
              Clear
            </Button>
          </div>
          <div className="rounded-md border border-dashed border-slate-300 bg-white">
            <canvas ref={canvasRef} className="h-40 w-full cursor-crosshair touch-none" />
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="typedSig">Full Name</Label>
            <Input
              id="typedSig"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder="Type your full legal name"
            />
          </div>
          <div className="space-y-1">
            <Label>Style</Label>
            <div className="grid grid-cols-3 gap-2">
              {['cursive', 'serif', 'sans'].map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setFontFamily(style)}
                  className={`rounded-md border px-2 py-2 text-xs capitalize ${
                    fontFamily === style
                      ? 'border-primary bg-primary/5 text-primary font-medium'
                      : 'border-border bg-white text-slate-600'
                  }`}
                >
                  {style}
                </button>
              ))}
            </div>
          </div>
          <div className="flex h-24 items-center justify-center rounded-md border border-slate-200 bg-white px-4">
            <span className={`text-2xl text-slate-900 ${FONT_STYLE_MAP[fontFamily]}`}>
              {typedText.trim() || 'Signature Preview'}
            </span>
          </div>
        </div>
      )}

      <label className="flex items-start gap-2 rounded-md border border-border bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={consentAccepted}
          onChange={(e) => setConsentAccepted(e.target.checked)}
        />
        <span>
          I agree to sign this document electronically using a{' '}
          <strong>{method === 'DRAWN' ? 'Drawn' : 'Typed'} Electronic Signature</strong> (not a
          provider-issued Aadhaar eSign digital certificate).
        </span>
      </label>

      {localError ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {localError}
        </div>
      ) : null}

      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? 'Applying Signature...' : 'Adopt & Submit Signature'}
      </Button>
    </form>
  );
}
