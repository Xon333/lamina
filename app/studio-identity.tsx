import {useState} from 'react';
import {OPENSTAX_BOOK_URL} from './structure-study-data';
import {ArrowUpRight, Info, Moon, Sun} from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

export function AtlasBrand() {
  return (
    <span className="atlas-brand">
      <span className="brand-mark" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M6.5 4.5C6.5 11.5 7.2 15.2 10.2 17.4C12.3 18.9 15.4 19 19 18.2"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
          <path
            d="M10.2 5.2C10.2 10.4 10.9 13.3 13.2 14.9C14.8 16 16.9 16.1 19.2 15.6"
            stroke="var(--brand-mark-mid)"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
          <path
            d="M13.8 6.4C13.9 9.5 14.5 11.4 16.1 12.4C17.1 13 18.1 13.1 19.2 12.9"
            stroke="var(--brand-mark-accent)"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
        </svg>
      </span>
      Lamina
    </span>
  );
}

export function ThemeToggle({sl = false}: {sl?: boolean}) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const label = dark
    ? sl
      ? 'Svetla tema'
      : 'Switch to light mode'
    : sl
      ? 'Temna tema'
      : 'Switch to dark mode';
  return (
    <button
      className="theme-toggle"
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        const next = !dark;
        document.documentElement.classList.toggle('dark', next);
        document
          .querySelector('meta[name="theme-color"]')
          ?.setAttribute('content', next ? '#182326' : '#f7f5ef');
        setDark(next);
        try {
          localStorage.setItem('human-atlas.theme', next ? 'dark' : 'light');
        } catch {}
      }}
    >
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

const citationLinks = [
  ['BodyParts3D 4.0 dataset', 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html'],
  ['DBCLS license notice', 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html'],
  ['CC BY 4.0 license', 'https://creativecommons.org/licenses/by/4.0/'],
] as const;

export function CreditsButton({compact = false, sl = false}: {compact?: boolean; sl?: boolean}) {
  const label = sl ? 'Viri in avtorstvo' : 'Sources & credits';
  return (
    <Sheet>
      <SheetTrigger
        className={compact ? 'credits-trigger compact' : 'credits-trigger'}
        aria-label={label}
        title={label}
      >
        <Info size={17} />
        {!compact && <span>{label}</span>}
      </SheetTrigger>
      <SheetContent className="credits-sheet" lang="en">
        <SheetTitle className="sheet-title">Sources &amp; credits</SheetTitle>
        <SheetDescription className="sheet-intro">
          Lamina uses the BodyParts3D adult male reference model.
        </SheetDescription>
        <section>
          <h3>Model and license</h3>
          <p>
            BodyParts3D, © The Database Center for Life Science (DBCLS). Licensed under Creative
            Commons Attribution 4.0 International.
          </p>
          <div className="credit-links">
            {citationLinks.map(([title, href]) => (
              <a key={href} href={href} target="_blank" rel="noreferrer">
                {title}
                <ArrowUpRight size={15} />
              </a>
            ))}
          </div>
        </section>
        <section>
          <h3>Source publication</h3>
          <p>
            Mitsuhashi N. et al. (2009).{' '}
            <cite>BodyParts3D: 3D structure database for anatomical concepts.</cite> Nucleic Acids
            Research, 37, D782–D785.
          </p>
          <a href="https://doi.org/10.1093/nar/gkn613" target="_blank" rel="noreferrer">
            doi.org/10.1093/nar/gkn613 <ArrowUpRight size={15} />
          </a>
        </section>
        <section>
          <h3>Textbook reference</h3>
          <p>
            OpenStax, Rice University. The online edition uses the Creative Commons
            Attribution-NonCommercial-ShareAlike 4.0 license.
          </p>
          <a href={OPENSTAX_BOOK_URL} target="_blank" rel="noreferrer">
            Anatomy and Physiology 2e <ArrowUpRight size={15} />
          </a>
        </section>
        <section>
          <h3>Adaptations and scope</h3>
          <p>
            Lamina converts the axes and units, simplifies the meshes, and assigns display colors
            and regional groups. The thorax illustration is a still rendering of these meshes. The
            model represents one reference anatomy for teaching.
          </p>
          <a href="/ATTRIBUTION.md" target="_blank" rel="noreferrer">
            Full attribution and model history <ArrowUpRight size={15} />
          </a>
        </section>
      </SheetContent>
    </Sheet>
  );
}
