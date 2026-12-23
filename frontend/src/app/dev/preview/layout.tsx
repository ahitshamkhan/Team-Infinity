import { ThemeProvider } from "@/components/finance/theme-provider";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      {children}
    </ThemeProvider>
  );
}
