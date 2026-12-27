import { GUIDES } from "@/lib/guides";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CODE_MAX_LENGTH, type CodeKind, codeExample } from "@/lib/creation-codes";

interface CreationCodeInputProps {
  kind: CodeKind;
  /** What it's for: a season needs a league's code. */
  what?: "tournament" | "league" | "season";
  value: string;
  onChange: (code: string) => void;
  /** Enter, as on the device's keyboard. */
  onEnter: () => void;
  /** Why it can't be used, if it can't. */
  problem: string | null;
}

/** A wizard's first step: the code that lets someone create one (spec: creation-codes, D11). */
export default function CreationCodeInput({ kind, what = kind, value, onChange, onEnter, problem }: CreationCodeInputProps) {
  return (
    <div className="space-y-6 pb-6">
      <p>
        Creating a {what} needs a code while Dartsy is being tested. It&apos;s free{what === "league" && ", and covers the first season"}.
      </p>
      <div className="space-y-2">
        <Label htmlFor="creationCode" className="text-lg">
          Code
        </Label>
        <Input
          id="creationCode"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && onEnter()}
          placeholder={codeExample(kind)}
          maxLength={CODE_MAX_LENGTH}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          aria-invalid={problem !== null}
          aria-describedby="creationCodeProblem"
          className="h-14 font-mono text-base uppercase placeholder:normal-case sm:text-xl"
        />
        <p id="creationCodeProblem" aria-live="polite" className="text-sm text-red-700 dark:text-red-300">
          {problem}
        </p>
      </div>
      <p>
        New to this?{" "}
        {/* In a tab of its own, so what's been entered here stays. */}
        <a href={GUIDES[kind].path} target="_blank" className="inline-flex min-h-11 items-center underline underline-offset-4">
          Read how to run a {kind}
          <span className="sr-only"> (opens a new tab)</span>
        </a>
      </p>
    </div>
  );
}
