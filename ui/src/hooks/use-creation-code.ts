"use client";

import { useState } from "react";
import { hasStatus } from "@/lib/api-request";
import { checkCode, CODE_REFUSED, type CodeKind, wrongKind } from "@/lib/creation-codes";

/** A wizard's code step (spec: creation-codes, D11, D15). */
export interface CreationCode {
  code: string;
  /** For CreationCodeInput. */
  input: { value: string; onChange: (code: string) => void; problem: string | null };
  isChecking: boolean;
  canCheck: boolean;
  /** Whether the code can be used, asking the server if need be. If it can't, `input` says why. */
  check: () => Promise<boolean>;
  /** The server refused it at the end: it's been used or has expired since it was checked. */
  refuse: () => void;
}

export function useCreationCode(kind: CodeKind): CreationCode {
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  /** The code that was found to be usable. Not checked again: once it's made something, it would be refused. */
  const [checkedCode, setCheckedCode] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const canCheck = code.trim() !== "" && !isChecking;

  const check = async () => {
    if (!canCheck) return false;
    if (code === checkedCode) return true;
    const wrong = wrongKind(code, kind);
    setProblem(wrong);
    if (wrong !== null) return false;
    setIsChecking(true);
    try {
      await checkCode(kind, code);
      setCheckedCode(code);
      return true;
    } catch (error) {
      console.error("Couldn't check the code", error);
      setProblem(hasStatus(error, 404) ? CODE_REFUSED : "Couldn't check the code. Please try again.");
      return false;
    } finally {
      setIsChecking(false);
    }
  };

  const change = (typed: string) => {
    // What's gone on with has to be what was checked.
    if (isChecking) return;
    setCode(typed);
    setProblem(null);
  };
  const refuse = () => {
    setCheckedCode(null);
    setProblem(CODE_REFUSED);
  };
  return { code, input: { value: code, onChange: change, problem }, isChecking, canCheck, check, refuse };
}
