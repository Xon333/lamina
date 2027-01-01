import {useEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {Link2, X} from 'lucide-react';
import {Button} from '@/components/ui/button';

export function CopySceneLink({sl = false}: {sl?: boolean}) {
  const [copied, setCopied] = useState(false),
    [reveal, setReveal] = useState(false);
  const copyButton = useRef<HTMLButtonElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timeout.current) clearTimeout(timeout.current);
    },
    [],
  );
  const closeAddress = () => {
    setReveal(false);
    copyButton.current?.focus();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
    } catch {
      flushSync(() => setReveal(true));
      address.current?.select();
      try {
        if (!document.execCommand('copy')) return;
      } catch {
        return;
      }
      closeAddress();
    }
    setCopied(true);
    if (timeout.current) clearTimeout(timeout.current);
    timeout.current = setTimeout(() => setCopied(false), 2200);
  };
  return (
    <div className="scene-link-control">
      <Button
        ref={copyButton}
        variant="ghost"
        onClick={copy}
        aria-label={sl ? 'Kopiraj povezavo do trenutnega izbora' : 'Copy a link to this selection'}
      >
        <Link2 size={15} />
        {copied ? (sl ? 'Kopirano' : 'Copied') : sl ? 'Povezava' : 'Copy link'}
      </Button>
      <span role="status" className="sr-only">
        {copied ? (sl ? 'Povezava je kopirana.' : 'Link copied.') : ''}
      </span>
      {reveal && (
        <div className="copy-fallback">
          <label>
            {sl ? 'Kopiraj naslov' : 'Copy this address'}
            <input
              ref={address}
              autoFocus
              readOnly
              value={location.href}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  closeAddress();
                }
              }}
            />
          </label>
          <button
            type="button"
            className="close-address"
            aria-label={sl ? 'Zapri naslov' : 'Close address'}
            onClick={closeAddress}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
