"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface NumpadProps {
  currentValue: string;
  onNumberPress: (num: string) => void;
  onDelete: () => void;
  onSubmit: () => void;
  disabled: boolean;
  className?: string;
}

const DIGITS = ["7", "8", "9", "4", "5", "6", "1", "2", "3"];

/** Calculator-order keypad. Its keys share whatever height the parent gives it (four equal rows). */
export default function Numpad({ currentValue, onNumberPress, onDelete, onSubmit, disabled, className }: NumpadProps) {
  const key = "h-full min-h-11 text-3xl font-bold sm:text-4xl";
  // Words, not digits: a size smaller, so "Delete" fits a 320px-wide phone's key with room to spare.
  const wordKey = "h-full min-h-11 text-2xl font-bold sm:text-4xl";

  return (
    <div className={cn("grid grid-cols-3 grid-rows-4 gap-2", className)}>
      {DIGITS.map(num => (
        <Button key={num} variant="outline" className={key} onClick={() => onNumberPress(num)} disabled={disabled}>
          {num}
        </Button>
      ))}
      <Button
        variant="destructive"
        className={wordKey}
        onClick={onDelete}
        disabled={disabled || currentValue.length === 0}
        aria-label="Delete last digit"
      >
        Delete
      </Button>
      <Button variant="outline" className={key} onClick={() => onNumberPress("0")} disabled={disabled}>
        0
      </Button>
      <Button
        className={cn(wordKey, "bg-green-600 text-white hover:bg-green-700")}
        onClick={onSubmit}
        disabled={disabled || currentValue.length === 0}
        aria-label="Enter score"
      >
        Enter
      </Button>
    </div>
  );
}
