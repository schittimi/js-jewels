import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

const BottomSheet = ({ isOpen, onClose, title, children, fixedHeight = false }) => {
  // Android Chrome and iOS Safari shrink only the *visual* viewport when the on-screen keyboard opens;
  // position:fixed elements stay where they are. A bottom-anchored sheet that gets short (e.g. a search
  // with one result) would then sit entirely behind the keyboard, leaving only the dimmed backdrop.
  const [keyboardLayout, setKeyboardLayout] = useState(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!isOpen || !viewport) return undefined;

    const update = () => {
      setKeyboardLayout({
        // gap between the bottom of the screen and the bottom of the visible area
        bottom: Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)),
        maxHeight: Math.round(Math.min(window.innerHeight * 0.8, viewport.height - 16))
      });
    };

    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      setKeyboardLayout(null);
    };
  }, [isOpen]);

  // Prevent body scroll when sheet is open
  useEffect(() => {
    const root = document.documentElement;
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      // Swipes that overshoot the sheet must not chain to the page: on Android that triggers
      // pull-to-refresh, which reloads the app and loses the invoice draft
      root.style.overscrollBehaviorY = 'contain';
      document.body.style.overscrollBehaviorY = 'contain';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
      root.style.overscrollBehaviorY = '';
      document.body.style.overscrollBehaviorY = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/50 transition-opacity"
        onClick={onClose}
      />
      
      {/* Sheet. fixedHeight keeps the top edge (and any search box in it) from moving as the content grows or shrinks */}
      <div
        className={`absolute bottom-0 left-0 right-0 max-w-[430px] mx-auto bg-white rounded-t-3xl slide-up max-h-[80vh] flex flex-col ${fixedHeight ? 'h-[80vh]' : ''}`}
        style={keyboardLayout
          ? { bottom: keyboardLayout.bottom, [fixedHeight ? 'height' : 'maxHeight']: keyboardLayout.maxHeight }
          : undefined}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
          <button
            onClick={onClose}
            className="p-2 -mr-2 rounded-full hover:bg-gray-100 transition-colors"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>
        
        {/* Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4">
          {children}
        </div>
      </div>
    </div>
  );
};

export default BottomSheet;
