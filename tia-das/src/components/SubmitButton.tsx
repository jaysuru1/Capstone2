"use client";

import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { btn } from "@/components/ui";

export function SubmitButton({
  children,
  pendingText = "Working…",
  className = btn.primary,
  icon,
}: {
  children: ReactNode;
  pendingText?: string;
  className?: string;
  icon?: ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={className} aria-busy={pending}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {pending ? pendingText : children}
    </button>
  );
}
