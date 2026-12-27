"use client";

import { type ReactNode, useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";

/**
 * A full-screen task over the page it's opened from, which stays as it was beneath: for something quick that's done over
 * and over, like a night's results. `children` is a TaskCard.
 */
export default function TaskDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          ref={content}
          tabIndex={-1}
          aria-describedby={undefined}
          className="fixed inset-0 z-50 bg-secondary outline-hidden"
          onOpenAutoFocus={(event) => {
            // Not its first field, which would bring up a phone's keyboard before it's been read.
            event.preventDefault();
            content.current?.focus();
          }}
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
