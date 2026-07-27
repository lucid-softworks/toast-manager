import { act, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ToastManagerProvider,
  useToast,
  useToastManager,
  type ToastCloseReason,
  type ToastController,
  type ToastManager,
} from "../src/index.js";

interface ManagerProbeProps {
  readonly capture: (manager: ToastManager) => void;
}

function ManagerProbe({ capture }: ManagerProbeProps): null {
  const manager = useToastManager();

  useEffect(() => {
    capture(manager);
  }, [capture, manager]);

  return null;
}

function DismissContent(): ReactElement {
  const toast = useToast();

  return (
    <button onClick={toast.close} type="button">
      Dismiss
    </button>
  );
}

function InvalidManager(): null {
  useToastManager();
  return null;
}

function InvalidToast(): null {
  useToast();
  return null;
}

function captureManager(
  providerProps: {
    readonly defaultDuration?: number | null;
    readonly portalContainer?: Element;
    readonly viewportClassName?: string;
    readonly viewportLabel?: string;
  } = {},
): ToastManager {
  let manager: ToastManager | undefined;
  render(
    <ToastManagerProvider {...providerProps}>
      <ManagerProbe
        capture={(value) => {
          manager = value;
        }}
      />
    </ToastManagerProvider>,
  );
  return manager!;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ToastManagerProvider", () => {
  it("shows accessible toast content in a custom viewport", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const manager = captureManager({
      defaultDuration: null,
      portalContainer: container,
      viewportClassName: "toast-stack",
      viewportLabel: "Application messages",
    });

    act(() => {
      manager.show({
        className: "saved-toast",
        content: "Account saved",
        id: "saved",
        priority: "high",
        tone: "success",
      });
    });

    const viewport = screen.getByRole("list", {
      name: "Application messages",
    });
    const alert = screen.getByRole("alert");
    expect(viewport.parentElement).toBe(container);
    expect(viewport.className).toBe("toast-stack");
    expect(alert.textContent).toBe("Account saved");
    expect(alert.getAttribute("aria-atomic")).toBe("true");
    expect(alert.parentElement?.className).toBe("saved-toast");
    expect(alert.parentElement?.dataset.toastId).toBe("saved");
    expect(alert.parentElement?.dataset.toastTone).toBe("success");

    act(() => manager.clear());
    expect(screen.queryByRole("list")).toBeNull();
    container.remove();
  });

  it.each([
    [
      "dismiss",
      (_manager: ToastManager, controller: ToastController) => {
        act(() => controller.close());
      },
    ],
    [
      "external",
      (manager: ToastManager) => {
        act(() => manager.close({ id: "closable" }));
      },
    ],
  ] satisfies ReadonlyArray<
    readonly [
      ToastCloseReason,
      (manager: ToastManager, controller: ToastController) => void,
    ]
  >)("reports the %s close reason", (reason, closeToast) => {
    const manager = captureManager({ defaultDuration: null });
    const onClose = vi.fn<(value: ToastCloseReason) => void>();
    let controller: ToastController | undefined;
    act(() => {
      controller = manager.show({
        content: <DismissContent />,
        id: "closable",
        onClose,
      });
    });

    closeToast(manager, controller!);

    expect(onClose).toHaveBeenCalledWith(reason);
    expect(screen.queryByRole("status")).toBeNull();

    act(() => {
      controller!.close();
      manager.close({ id: "missing" });
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("allows toast content to dismiss itself", () => {
    const manager = captureManager({ defaultDuration: null });
    const onClose = vi.fn<(value: ToastCloseReason) => void>();
    act(() => {
      manager.show({
        content: <DismissContent />,
        id: "self-dismiss",
        onClose,
      });
    });

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(onClose).toHaveBeenCalledWith("dismiss");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("replaces a toast with the same id and restarts its timer", () => {
    vi.useFakeTimers();
    const firstClose = vi.fn<(value: ToastCloseReason) => void>();
    const secondClose = vi.fn<(value: ToastCloseReason) => void>();
    const manager = captureManager();
    let firstController: ToastController | undefined;

    act(() => {
      manager.show({
        content: "Sibling",
        duration: null,
        id: "sibling",
      });
      firstController = manager.show({
        content: "First",
        duration: 1000,
        id: "progress",
        onClose: firstClose,
      });
      vi.advanceTimersByTime(750);
      manager.show({
        content: "Second",
        duration: 1000,
        id: "progress",
        onClose: secondClose,
      });
    });

    expect(firstClose).toHaveBeenCalledWith("replaced");
    expect(screen.queryByText("First")).toBeNull();
    expect(screen.getByText("Second")).toBeDefined();

    act(() => firstController!.close());
    expect(screen.getByText("Second")).toBeDefined();

    act(() => vi.advanceTimersByTime(999));
    expect(screen.getByText("Second")).toBeDefined();

    act(() => vi.advanceTimersByTime(1));
    expect(secondClose).toHaveBeenCalledWith("expired");
    expect(screen.queryByText("Second")).toBeNull();
    expect(screen.getByText("Sibling")).toBeDefined();
    act(() => manager.clear());
  });

  it("pauses expiration while hovered or focused", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const onClose = vi.fn<(value: ToastCloseReason) => void>();
    const manager = captureManager();
    act(() => {
      manager.show({
        content: <button type="button">Focusable message</button>,
        duration: 1000,
        id: "pausable",
        onClose,
      });
    });

    const item = screen.getByRole("status").parentElement!;
    act(() => vi.advanceTimersByTime(400));
    fireEvent.mouseEnter(item);
    act(() => vi.advanceTimersByTime(1000));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseLeave(item);
    act(() => vi.advanceTimersByTime(300));
    fireEvent.focus(screen.getByRole("button"));
    fireEvent.mouseEnter(item);
    fireEvent.mouseLeave(item);
    act(() => vi.advanceTimersByTime(1000));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.blur(screen.getByRole("button"), {
      relatedTarget: document.body,
    });
    act(() => vi.advanceTimersByTime(299));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onClose).toHaveBeenCalledWith("expired");
  });

  it("does not resume when focus moves within a toast", () => {
    vi.useFakeTimers();
    const manager = captureManager();
    act(() => {
      manager.show({
        content: (
          <>
            <button type="button">First</button>
            <button type="button">Second</button>
          </>
        ),
        duration: 1,
        id: "focus-movement",
      });
    });

    const buttons = screen.getAllByRole("button");
    const first = buttons[0]!;
    const second = buttons[1]!;
    fireEvent.focus(first);
    fireEvent.blur(first, { relatedTarget: second });
    fireEvent.focus(second);
    act(() => vi.advanceTimersByTime(10));
    expect(screen.getByText("First")).toBeDefined();

    fireEvent.blur(second);
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText("First")).toBeNull();
  });

  it("clears every toast and tolerates omitted callbacks", () => {
    const firstClose = vi.fn<(value: ToastCloseReason) => void>();
    const manager = captureManager({ defaultDuration: null });
    act(() => {
      manager.show({ content: "First", id: "first", onClose: firstClose });
      manager.show({ content: "Second", id: "second" });
      manager.clear();
      manager.clear();
    });

    expect(firstClose).toHaveBeenCalledWith("external");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("allows an explicit persistent duration to override the default", () => {
    vi.useFakeTimers();
    const manager = captureManager({ defaultDuration: 0 });
    act(() => {
      manager.show({
        content: "Persistent",
        duration: null,
        id: "persistent",
      });
      vi.runAllTimers();
    });

    expect(screen.getByText("Persistent")).toBeDefined();
    act(() => manager.clear());
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])(
    "rejects an invalid duration of %s",
    (duration) => {
      const manager = captureManager({ defaultDuration: null });
      expect(() => {
        manager.show({ content: "Invalid", duration, id: "invalid" });
      }).toThrow("Toast durations must be finite, non-negative numbers.");
    },
  );

  it("rejects invalid provider defaults and empty ids", () => {
    expect(() =>
      render(
        <ToastManagerProvider defaultDuration={-1}>
          Content
        </ToastManagerProvider>,
      ),
    ).toThrow("Toast durations must be finite, non-negative numbers.");

    const manager = captureManager({ defaultDuration: null });
    expect(() => manager.show({ content: "Invalid", id: " " })).toThrow(
      "Toast ids must not be empty.",
    );
  });

  it("does not render portals while server rendering", () => {
    vi.stubGlobal("document", undefined);

    expect(
      renderToString(
        <ToastManagerProvider>
          <span>Application</span>
        </ToastManagerProvider>,
      ),
    ).toContain("Application");
  });
});

describe("hooks", () => {
  it("requires useToastManager to be inside the provider", () => {
    expect(() => render(<InvalidManager />)).toThrow(
      "useToastManager must be used within a ToastManagerProvider.",
    );
  });

  it("requires useToast to be inside toast content", () => {
    expect(() =>
      render(
        <ToastManagerProvider>
          <InvalidToast />
        </ToastManagerProvider>,
      ),
    ).toThrow("useToast must be used within toast content.");
  });
});
