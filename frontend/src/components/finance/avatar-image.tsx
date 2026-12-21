"use client";
import { useState, type ReactNode } from "react";

export function AvatarImage({
  src,
  fallback,
}: {
  src: string;
  fallback: ReactNode;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (failedSrc === src) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailedSrc(src)}
      className="size-full object-cover"
    />
  );
}
