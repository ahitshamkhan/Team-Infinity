import { Suspense } from "react";
import { LoadingState } from "@/components/finance/primitives";
import { ThemeProvider } from "@/components/finance/theme-provider";
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <Suspense fallback={<LoadingState />}>{children}</Suspense>
    </ThemeProvider>
  );
}
