import { useEffect } from 'react';

/** يحفظ القيمة على الجهاز كلما تغيّرت */
export function usePersist<T>(value: T, save: (v: T) => void): void {
  useEffect(() => { save(value); }, [value, save]);
}
