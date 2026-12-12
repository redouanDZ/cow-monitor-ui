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
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    // 1. Save element that had focus before opening modal
    previousActiveElement.current = document.activeElement;

    // 2. Reference-counted body scroll lock (safe for nested modals)
    const currentLocks = Number(document.body.dataset.modalLockCount || '0');
    if (currentLocks === 0) {
      document.body.dataset.modalOriginalOverflow = document.body.style.overflow || '';
      document.body.style.overflow = 'hidden';
    }
    document.body.dataset.modalLockCount = String(currentLocks + 1);

    // 3. Focus first visible, enabled focusable element inside modal
    const focusableSelectors = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
    const getFocusable = () => {
      if (!modalRef.current) return [];
      return Array.from(modalRef.current.querySelectorAll(focusableSelectors))
        .filter(el => !el.disabled && el.offsetParent !== null);
    };

    const timer = setTimeout(() => {
      const focusableElements = getFocusable();
      if (focusableElements.length > 0) {
        focusableElements[0].focus();
      }
    }, 50);

    // 4. Keyboard handlers: Escape to close & Tab trap
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (typeof onCloseRef.current === 'function') {
          onCloseRef.current();
        }
        return;
      }

      if (e.key === 'Tab') {
        if (!modalRef.current) return;
        const focusableElements = getFocusable();

        if (focusableElements.length === 0) {
          e.preventDefault();
          return;
        }

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];
        const insideModal = modalRef.current.contains(document.activeElement);

        if (e.shiftKey) {
          if (!insideModal || document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (!insideModal || document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    // Cleanup: decrement scroll lock and restore focus
    return () => {
      clearTimeout(timer);
      const remaining = Math.max(0, Number(document.body.dataset.modalLockCount || '1') - 1);
      document.body.dataset.modalLockCount = String(remaining);
      if (remaining === 0) {
        document.body.style.overflow = document.body.dataset.modalOriginalOverflow || '';
        delete document.body.dataset.modalOriginalOverflow;
        delete document.body.dataset.modalLockCount;
      }
      window.removeEventListener('keydown', handleKeyDown);
      if (previousActiveElement.current && typeof previousActiveElement.current.focus === 'function') {
        previousActiveElement.current.focus();
      }
    };
  }, [isOpen, modalRef]);
}
