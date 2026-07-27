# `@lucid-softworks/toast-manager`

Manage accessible, timed application notifications from React. Toasts use
immediate controllers and close callbacks rather than promise-based results.

## Usage

```tsx
import { type ReactElement } from "react";

import {
  ToastManagerProvider,
  useToast,
  useToastManager,
  type ToastCloseReason,
} from "@lucid-softworks/toast-manager";

function SavedToast(): ReactElement {
  const toast = useToast();

  return (
    <div>
      <span>Account saved.</span>
      <button onClick={toast.close} type="button">
        Dismiss
      </button>
    </div>
  );
}

function AccountsPage(): ReactElement {
  const manager = useToastManager();

  function showSavedToast(): void {
    manager.show({
      id: "account-saved",
      content: <SavedToast />,
      duration: 5000,
      tone: "success",
      onClose(reason: ToastCloseReason) {
        console.log(`Toast closed: ${reason}`);
      },
    });
  }

  return (
    <button onClick={showSavedToast} type="button">
      Save account
    </button>
  );
}

export function App(): ReactElement {
  return (
    <ToastManagerProvider>
      <AccountsPage />
    </ToastManagerProvider>
  );
}
```

## Behaviour

Calling `manager.show()` with an existing ID replaces that toast and reports
`replaced` to its `onClose` callback. A controller's `close()` method reports
`dismiss`; `manager.close({ id })` and `manager.clear()` report `external`.
Expired timers report `expired`.

Timers pause while a toast is hovered or contains focus. Set `duration` to
`null` for a persistent toast. Normal-priority messages use an accessible
status region; high-priority messages use an alert region.

The viewport and each toast expose `data-toast-*` attributes for styling.
