"use client";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/** A web page can't keep a device to itself, but the device can keep itself to a page: how to. */
export default function BoardLockHelp() {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="link" className="h-12">
          Lock this device to its board
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Lock this device</AlertDialogTitle>
          <AlertDialogDescription>Keeps players on this page, if you&apos;re leaving the device at the board.</AlertDialogDescription>
        </AlertDialogHeader>
        <dl className="space-y-3">
          <div>
            <dt className="font-semibold">iPhone or iPad</dt>
            <dd>
              Turn on Guided Access in Settings, under Accessibility. Then come back here, press the side button (or the
              Home button) three times, and tap Start.
            </dd>
          </div>
          <div>
            <dt className="font-semibold">Android</dt>
            <dd>
              Turn on App pinning in Settings, under Security. Then open the recent apps, tap the browser&apos;s icon, and
              tap Pin. The names differ on some phones.
            </dd>
          </div>
        </dl>
        <AlertDialogCancel className="h-12">Close</AlertDialogCancel>
      </AlertDialogContent>
    </AlertDialog>
  );
}
