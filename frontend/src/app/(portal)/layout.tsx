import { Suspense } from "react";
import { LoadingState } from "@/components/finance/primitives";
import { ThemeProvider } from "@/components/finance/theme-provider";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      <Suspense fallback={<LoadingState />}>{children}</Suspense>
    </ThemeProvider>
  );
}
