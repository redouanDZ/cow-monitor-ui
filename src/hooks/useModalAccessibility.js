import { useEffect, useRef } from 'react';

/**
 * ♿ useModalAccessibility Hook
 * ----------------------------
 * إدارة إمكانية الوصول للنوافذ المنبثقة وفقاً لمعايير WAI-ARIA:
 * 1. حبس التركيز (Focus Trap) داخل النافذة لدعم لوحة المفاتيح.
 * 2. إغلاق النافذة بمفتاح Escape.
 * 3. منع تمرير الصفحة بالخلفية (Body Scroll Lock).
 * 4. إعادة التركيز للعنصر الذي فتح النافذة فور إغلاقها.
 */
export function useModalAccessibility({ isOpen = true, onClose, modalRef }) {
  const previousActiveElement = useRef(null);

  useEffect(() => {
    if (!isOpen) return;

    // 1. Save element that had focus before opening modal
    previousActiveElement.current = document.activeElement;

    // 2. Prevent background scrolling
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // 3. Focus first focusable element inside modal
    const focusableSelectors = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
    const timer = setTimeout(() => {
      if (modalRef.current) {
        const focusableElements = modalRef.current.querySelectorAll(focusableSelectors);
        if (focusableElements.length > 0) {
          focusableElements[0].focus();
        }
      }
    }, 50);

    // 4. Keyboard handlers: Escape to close & Tab trap
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (typeof onClose === 'function') {
          onClose();
        }
        return;
      }

      if (e.key === 'Tab') {
        if (!modalRef.current) return;
        const focusableElements = Array.from(modalRef.current.querySelectorAll(focusableSelectors))
          .filter(el => !el.disabled && el.offsetParent !== null);

        if (focusableElements.length === 0) {
          e.preventDefault();
          return;
        }

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          // Shift + Tab: if on first element, wrap to last
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          // Tab: if on last element, wrap to first
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    // Cleanup: restore body scroll and return focus
    return () => {
      clearTimeout(timer);
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      if (previousActiveElement.current && typeof previousActiveElement.current.focus === 'function') {
        previousActiveElement.current.focus();
      }
    };
  }, [isOpen, onClose, modalRef]);
}
