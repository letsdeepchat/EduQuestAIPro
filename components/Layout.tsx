import React, { useLayoutEffect, useRef } from 'react';
import { BrandLogo } from './BrandLogo';

interface LayoutProps {
  children: React.ReactNode;
  onGoHome: () => void;
  /** False during first-run AI Core setup: nothing to navigate to until a key is added. */
  showNav?: boolean;
  disableScroll?: boolean;
  /** Names the screen shown: when it changes, the page starts at its top again. */
  screenKey?: string;
  /** Full-screen exam: no app header, bottom bar or page padding. */
  focusMode?: boolean;
  /** Shown in the header on every screen (streak chip, avatar). */
  headerExtra?: React.ReactNode;
  /** The persistent bottom navigation bar. */
  bottomNav?: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children, onGoHome, showNav = true, disableScroll, screenKey, focusMode, headerExtra, bottomNav }) => {
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => { if (main.current) main.current.scrollTop = 0; }, [screenKey]);
  if (focusMode) {
    return <div className="h-screen h-dvh w-full overflow-hidden bg-[#FAF9F6]">{children}</div>;
  }

  return (
    <div className="h-screen h-dvh w-full flex flex-col overflow-hidden bg-[#FAF9F6]">
      <header className="bg-[#FAF9F6] border-b border-[#E5E2DC] shrink-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-[60px] gap-3">
            <BrandLogo onClick={onGoHome} />
            {showNav && headerExtra}
          </div>
        </div>
      </header>

      <main ref={main} className={`flex-1 w-full min-w-0 overflow-x-hidden ${disableScroll ? 'overflow-y-auto lg:overflow-hidden' : 'overflow-y-auto'} custom-scrollbar`}>
        <div className="min-h-full w-full min-w-0 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4 flex flex-col justify-start [&>*]:w-full [&>*]:min-w-0">
          {children}
        </div>
      </main>

      {showNav && bottomNav}
    </div>
  );
};

export default Layout;
