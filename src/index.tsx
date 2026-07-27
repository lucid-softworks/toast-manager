import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export type ToastCloseReason = "dismiss" | "expired" | "external" | "replaced";

export type ToastPriority = "normal" | "high";
export type ToastTone = "default" | "info" | "success" | "warning" | "error";

export interface ToastController {
  readonly id: string;
  close(): void;
}

export interface ShowToastOptions {
  readonly id: string;
  readonly content: ReactNode;
  readonly className?: string;
  readonly duration?: number | null;
  readonly onClose?: (reason: ToastCloseReason) => void;
  readonly priority?: ToastPriority;
  readonly tone?: ToastTone;
}

export interface CloseToastOptions {
  readonly id: string;
}

export interface ToastManager {
  show(options: ShowToastOptions): ToastController;
  close(options: CloseToastOptions): void;
  clear(): void;
}

export interface ToastManagerProviderProps {
  readonly children: ReactNode;
  readonly defaultDuration?: number | null;
  readonly portalContainer?: Element;
  readonly viewportClassName?: string;
  readonly viewportLabel?: string;
}

interface StoredToast {
  readonly className: string | undefined;
  readonly content: ReactNode;
  readonly controller: ToastController;
  readonly duration: number | null;
  readonly id: string;
  readonly instance: number;
  readonly onClose: ((reason: ToastCloseReason) => void) | undefined;
  readonly priority: ToastPriority;
  readonly tone: ToastTone;
}

const managerContext = createContext<ToastManager | undefined>(undefined);
const toastContext = createContext<ToastController | undefined>(undefined);

function validateDuration(duration: number | null): void {
  if (duration !== null && (!Number.isFinite(duration) || duration < 0)) {
    throw new Error("Toast durations must be finite, non-negative numbers.");
  }
}

interface ToastElementProps {
  readonly dismiss: (
    id: string,
    reason: ToastCloseReason,
    instance?: number,
  ) => void;
  readonly toast: StoredToast;
}

function ToastElement({ dismiss, toast }: ToastElementProps): ReactElement {
  const remainingDuration = useRef(toast.duration);
  const timerStartedAt = useRef(0);
  const [focusWithin, setFocusWithin] = useState(false);
  const [hovered, setHovered] = useState(false);
  const paused = focusWithin || hovered;

  useEffect(() => {
    if (paused || remainingDuration.current === null) {
      return;
    }

    timerStartedAt.current = Date.now();
    const timeout = window.setTimeout(() => {
      dismiss(toast.id, "expired", toast.instance);
    }, remainingDuration.current);

    return () => {
      window.clearTimeout(timeout);
      remainingDuration.current = Math.max(
        0,
        remainingDuration.current! - (Date.now() - timerStartedAt.current),
      );
    };
  }, [dismiss, paused, toast.id, toast.instance]);

  const handleBlur = useCallback((event: FocusEvent<HTMLLIElement>) => {
    if (
      !(event.relatedTarget instanceof Node) ||
      !event.currentTarget.contains(event.relatedTarget)
    ) {
      setFocusWithin(false);
    }
  }, []);

  return (
    <li
      className={toast.className}
      data-toast-id={toast.id}
      data-toast-tone={toast.tone}
      onBlur={handleBlur}
      onFocus={() => {
        setFocusWithin(true);
      }}
      onMouseEnter={() => {
        setHovered(true);
      }}
      onMouseLeave={() => {
        setHovered(false);
      }}
    >
      <div
        aria-atomic="true"
        role={toast.priority === "high" ? "alert" : "status"}
      >
        <toastContext.Provider value={toast.controller}>
          {toast.content}
        </toastContext.Provider>
      </div>
    </li>
  );
}

export function ToastManagerProvider({
  children,
  defaultDuration = 5000,
  portalContainer,
  viewportClassName,
  viewportLabel = "Notifications",
}: ToastManagerProviderProps): ReactElement {
  validateDuration(defaultDuration);

  const toastsReference = useRef<readonly StoredToast[]>([]);
  const instanceReference = useRef(0);
  const [toasts, setToasts] = useState<readonly StoredToast[]>([]);

  const replaceToasts = useCallback((nextToasts: readonly StoredToast[]) => {
    toastsReference.current = nextToasts;
    setToasts(nextToasts);
  }, []);

  const dismiss = useCallback(
    (id: string, reason: ToastCloseReason, instance?: number) => {
      const toast = toastsReference.current.find(
        (candidate) =>
          candidate.id === id &&
          (instance === undefined || candidate.instance === instance),
      );
      if (!toast) {
        return;
      }

      replaceToasts(
        toastsReference.current.filter((candidate) => candidate.id !== id),
      );
      toast.onClose?.(reason);
    },
    [replaceToasts],
  );

  const manager = useMemo<ToastManager>(
    () => ({
      show(options) {
        if (options.id.trim().length === 0) {
          throw new Error("Toast ids must not be empty.");
        }

        const duration =
          options.duration === undefined ? defaultDuration : options.duration;
        validateDuration(duration);

        const previousToast = toastsReference.current.find(
          (toast) => toast.id === options.id,
        );
        const instance = instanceReference.current;
        const controller: ToastController = {
          id: options.id,
          close() {
            dismiss(options.id, "dismiss", instance);
          },
        };
        const toast: StoredToast = {
          className: options.className,
          content: options.content,
          controller,
          duration,
          id: options.id,
          instance,
          onClose: options.onClose,
          priority: options.priority ?? "normal",
          tone: options.tone ?? "default",
        };
        instanceReference.current += 1;

        if (previousToast) {
          replaceToasts(
            toastsReference.current.map((candidate) =>
              candidate.id === options.id ? toast : candidate,
            ),
          );
          previousToast.onClose?.("replaced");
        } else {
          replaceToasts([...toastsReference.current, toast]);
        }

        return controller;
      },
      close({ id }) {
        dismiss(id, "external");
      },
      clear() {
        const openToasts = toastsReference.current;
        replaceToasts([]);
        for (const toast of openToasts) {
          toast.onClose?.("external");
        }
      },
    }),
    [defaultDuration, dismiss, replaceToasts],
  );

  const portal =
    typeof document === "undefined" || toasts.length === 0
      ? null
      : createPortal(
          <ol
            aria-label={viewportLabel}
            className={viewportClassName}
            data-toast-viewport=""
          >
            {toasts.map((toast) => (
              <ToastElement
                dismiss={dismiss}
                key={toast.instance}
                toast={toast}
              />
            ))}
          </ol>,
          portalContainer ?? document.body,
        );

  return (
    <managerContext.Provider value={manager}>
      {children}
      {portal}
    </managerContext.Provider>
  );
}

export function useToastManager(): ToastManager {
  const manager = useContext(managerContext);
  if (!manager) {
    throw new Error(
      "useToastManager must be used within a ToastManagerProvider.",
    );
  }

  return manager;
}

export function useToast(): ToastController {
  const toast = useContext(toastContext);
  if (!toast) {
    throw new Error("useToast must be used within toast content.");
  }

  return toast;
}
