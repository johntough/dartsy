
"use client";

import { useState } from 'react';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';
import { Delete, CornerDownLeft, ArrowUp, X, Check } from 'lucide-react';

interface OnScreenKeyboardProps {
  onKeyPress: (key: string) => void;
  onBackspace: () => void;
  onEnter?: () => void;
  onDone?: () => void;
  onClose: () => void;
  className?: string;
}

const keyRows = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

export default function OnScreenKeyboard({ onKeyPress, onBackspace, onEnter, onDone, onClose, className }: OnScreenKeyboardProps) {
  const [isShift, setIsShift] = useState(false);
  const [isCaps, setIsCaps] = useState(false);

  const handleKeyPress = (key: string) => {
    const char = isShift || isCaps ? key.toUpperCase() : key;
    onKeyPress(char);
    if (isShift && !isCaps) {
      setIsShift(false);
    }
  };

  const handleShift = () => {
    setIsShift(!isShift);
  };

  const handleCapsLock = () => {
    const newCapsState = !isCaps;
    setIsCaps(newCapsState);
    setIsShift(newCapsState);
  }

  return (
    <div className={cn("w-full space-y-1 rounded-t-lg bg-muted/80 p-1 shadow-lg backdrop-blur-sm sm:space-y-2 sm:p-2", className)}>
      <div className="flex justify-end pr-2">
         <Button variant="ghost" size="icon" onClick={onClose} className="h-9 w-9 sm:h-10 sm:w-10">
            <X />
            <span className="sr-only">Close Keyboard</span>
        </Button>
      </div>
      {keyRows.map((row, rowIndex) => (
        <div key={rowIndex} className="flex justify-center gap-1 sm:gap-2">
          {rowIndex === 1 && <div className="w-[4%] shrink-0" />}
          {rowIndex === 2 && (
             <Button variant="secondary" size="icon" onClick={handleShift} aria-label="Shift" className={cn("h-11 w-11 shrink-0 text-lg sm:h-12 sm:w-14", (isShift || isCaps) && 'bg-primary/50')}>
                <ArrowUp />
            </Button>
          )}
          {row.map(key => (
            <Button key={key} variant="secondary" onClick={() => handleKeyPress(key)} className="h-11 min-w-0 flex-1 px-0 text-lg sm:h-12 sm:text-xl">
              {isShift || isCaps ? key.toUpperCase() : key}
            </Button>
          ))}
           {rowIndex === 2 && (
             <Button variant="secondary" size="icon" onClick={onBackspace} aria-label="Backspace" className="h-11 w-11 shrink-0 sm:h-12 sm:w-14">
                <Delete className="h-6 w-6" />
            </Button>
          )}
        </div>
      ))}
      <div className="flex justify-center gap-1 sm:gap-2">
        <Button variant="secondary" onClick={handleCapsLock} className={cn("h-11 w-16 shrink-0 px-0 text-base sm:h-12 sm:w-28 sm:text-lg", isCaps && 'bg-primary text-primary-foreground')}>
          Caps
        </Button>
        <Button variant="secondary" onClick={() => handleKeyPress(' ')} className="h-11 min-w-0 flex-grow text-base sm:h-12 sm:text-lg">
          Space
        </Button>
        {onEnter && (
            <Button variant="secondary" onClick={onEnter} className="h-11 w-20 shrink-0 px-0 text-base sm:h-12 sm:w-28 sm:text-lg">
                <CornerDownLeft className="hidden sm:block" />
                Enter
            </Button>
        )}
        {onDone && (
            <Button onClick={onDone} className="h-11 w-20 shrink-0 px-0 text-base sm:h-12 sm:w-28 sm:text-lg">
                <Check className="hidden sm:block" />
                Done
            </Button>
        )}
      </div>
    </div>
  );
}
