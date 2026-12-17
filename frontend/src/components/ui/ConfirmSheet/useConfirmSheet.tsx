import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";
import ConfirmSheet from "./ConfirmSheet";

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

/**
 * Promise-based confirmation backed by a {@link ConfirmSheet}. The component renders
 * `confirmSheet` itself, so no provider is needed. An open question resolves `false` when it is
 * replaced by another one or when the component unmounts.
 */
export function useConfirmSheet(): { confirm: ConfirmFn; confirmSheet: ReactElement | null } {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolveRef = useRef<((value: boolean) => void) | null>(null);

  const settle = useCallback((value: boolean) => {
    resolveRef.current?.(value);
    resolveRef.current = null;
    setOptions(null);
  }, []);

  const confirm = useCallback<ConfirmFn>((nextOptions) => {
    resolveRef.current?.(false);

    return new Promise<boolean>((resolve) => {
      resolveRef.current = resolve;
      setOptions(nextOptions);
    });
  }, []);

  const handleCancel = useCallback(() => settle(false), [settle]);
  const handleConfirm = useCallback(() => settle(true), [settle]);

  useEffect(() => () => {
    resolveRef.current?.(false);
    resolveRef.current = null;
  }, []);

  const confirmSheet = options ? (
    <ConfirmSheet
      confirmLabel={options.confirmLabel}
      message={options.message}
      open
      title={options.title}
      onCancel={handleCancel}
      onConfirm={handleConfirm}
    />
  ) : null;

  return { confirm, confirmSheet };
}
